# Design — `pagos-reembolsos`

> Fase: **sdd-design** · Fecha: 2026-12-08 · Spec: `spec.md` · Explore: `explore.md` · **SOLO SPECS** (no se escribe código ni migración).
> Riesgo **ALTO** (dinero) ⇒ entrega **escalonada con rollback por paso** (ver §9). Nunca big-bang.

## 1. Capas y archivos

El feature `payments` del repo usa `lib/` plano con `server-only` (`payments/lib/*.ts`), **no** `application/`+`domain/` (eso lo usan antifraude/entrega). **Se sigue el patrón existente** (`constitution.mdc` → «código existente»); la inconsistencia entre features se señala, no se corrige acá.

| Archivo | Rol | Capa | Nuevo |
|---|---|---|---|
| `src/features/payments/lib/refund-state.ts` | Transición de estado + clasificación de error + cálculo del tope. **Puro**, sin `pg`. | Dominio | **sí** |
| `src/features/payments/lib/request-refund.ts` | Caso de uso «crear solicitud» (adapter de `PaymentRefundPort`). | Use case | **sí** |
| `src/features/payments/lib/approve-refund.ts` | Caso de uso «aprobar» (wallet ⇒ acredita; invitado ⇒ `approved`). | Use case | **sí** |
| `src/features/payments/lib/reject-refund.ts` | Caso de uso «rechazar». | Use case | **sí** |
| `src/features/payments/lib/refunds.ts` | `createRefund` / `adminMarkRefundDone`. | Use case | **no se toca** |
| `src/features/payments/lib/money.ts` | `amountBobFromOrder` / `bobEquivalentFromUsd`. | Dominio | **no se toca** |
| `src/features/payments/lib/refund-policy.ts` | `resolveRefundDestination`. | Dominio | **no se toca** |
| `db/migrations/0011_pagos_reembolsos.sql` | Estado `approved`, `approved_by/at`, índices. | Infra | **sí** |

**Por qué no hay `repository`:** el repo pasa el `PoolClient` del llamador (Unit of Work explícito) — `createRefund(db, …)` es el precedente. Los casos de uso nuevos reciben `db: PoolClient` y no abren transacción.

## 2. Migración `0011_pagos_reembolsos.sql` (DDL propuesta, aditiva)

```sql
-- migrate:up
-- Estado 'approved' (expand). No borra filas ni columnas.

ALTER TABLE refunds DROP CONSTRAINT IF EXISTS refunds_status_check;
ALTER TABLE refunds DROP CONSTRAINT IF EXISTS ck_refund_status;
ALTER TABLE refunds
  ADD CONSTRAINT ck_refund_status
  CHECK (status IN ('requested', 'approved', 'done', 'rejected'));

ALTER TABLE refunds ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES users(id);
ALTER TABLE refunds ADD COLUMN IF NOT EXISTS approved_at timestamptz;
ALTER TABLE refunds DROP CONSTRAINT IF EXISTS ck_refund_approved;
ALTER TABLE refunds
  ADD CONSTRAINT ck_refund_approved
  CHECK (status <> 'approved' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL));

-- Un reembolso activo por conversación, ahora incluyendo 'approved'.
DROP INDEX IF EXISTS uq_refunds_one_active_per_conversation;
CREATE UNIQUE INDEX IF NOT EXISTS uq_refunds_one_active_per_conversation
  ON refunds (conversation_id)
  WHERE conversation_id IS NOT NULL AND status IN ('requested', 'approved', 'done');

-- Soporte del tope por pedido (AC-R-08).
CREATE INDEX IF NOT EXISTS ix_refunds_order_active
  ON refunds (order_id)
  WHERE status IN ('requested', 'approved', 'done');

-- migrate:down
DROP INDEX IF EXISTS ix_refunds_order_active;
DROP INDEX IF EXISTS uq_refunds_one_active_per_conversation;
CREATE UNIQUE INDEX IF NOT EXISTS uq_refunds_one_active_per_conversation
  ON refunds (conversation_id)
  WHERE conversation_id IS NOT NULL AND status IN ('requested', 'done');
ALTER TABLE refunds DROP CONSTRAINT IF EXISTS ck_refund_approved,
  DROP COLUMN IF EXISTS approved_at,
  DROP COLUMN IF EXISTS approved_by;
ALTER TABLE refunds DROP CONSTRAINT IF EXISTS ck_refund_status;
ALTER TABLE refunds ADD CONSTRAINT ck_refund_status
  CHECK (status IN ('requested', 'done', 'rejected'));
```

**Correctitud contra el esquema real** (`database/SKILL.md` → verificación obligatoria):

- `refunds.id`, `order_id`, `payment_id`, `conversation_id`, `amount_bob`, `destination`, `status`, `processed_by`, `processed_at`, `external_ref`, `updated_at` — existen: `0001_baseline.sql:565-586`.
- ✅ `users(id)` — existe: `0001_baseline.sql` tabla `users` (PK `id`, referenciada por `refunds.requested_by:577`).
- ⚠️ **Nombre del CHECK de `status`:** `0001:574` es un `CHECK` **inline** sin nombre explícito ⇒ PG lo nombra `refunds_status_check`. El `down`/nombre puede variar si otra migración lo recreó; el DDL usa `DROP CONSTRAINT IF EXISTS` con **ambos** nombres candidatos y el apply verifica con `test:pg`. `test:pg` reconstruye desde cero: si el nombre real difiere, el gate lo muestra.
- ⚠️ **`uq_refunds_one_active_per_conversation` lo crea `0007`** (`:53-56`), que al escribir esta spec está **untracked**. Por eso el `DROP INDEX IF EXISTS` es condicional y la migración es idempotente sin `0007`.
- Sin `NOT NULL` nuevo sobre tabla existente (las 2 columnas son nullable). Sin backfill.

**Orden de deploys:** `0011` es expand puro; el código nuevo (`approved`) requiere `0011` aplicada. Si el código llega antes, `requestRefund`/`approve` fallan cerrado con `REFUND_STATE_UNSUPPORTED` (nunca simulan). Ver §9.

**Datos destructivos en el `down`:** el `down` **borra** `approved_by`/`approved_at` y devuelve el CHECK sin `'approved'`. Aunque no toca dinero, sí borra la traza de quién aprobó (`data-safety.md` Regla 1): antes de correrlo sobre datos reales → **dump con timestamp** de `refunds` y **aviso del alcance** (cuántas filas en `status='approved'` quedarían sin actor). Guarda recomendada en el propio `down`: si existe alguna fila `status='approved'`, el rollback debe **abortar** (no hay a qué estado volver sin perder la decisión) — se resuelve a mano con OK del dev.

## 3. Contratos (firmas exactas)

```ts
// src/features/payments/lib/request-refund.ts
import type { PoolClient } from "pg";

export type RequestRefundInput = {
  conversationId: string;
  orderId: string;
  orderItemId?: string | null;
  reason: string | null;            // nota ≤ 280, sin HTML
  requestedByUserId: string | null; // null = invitado
  guestWhatsapp?: string | null;    // solo invitado, E.164
};

export type RequestRefundResult =
  | { kind: "requested"; refundId: string }
  | { kind: "rejected"; code: string };

export async function requestRefund(
  db: PoolClient,
  input: RequestRefundInput,
): Promise<RequestRefundResult>;
```

```ts
// src/features/payments/lib/approve-refund.ts
export type ApproveRefundResult = {
  refundId: string;
  destination: "wallet" | "original_method";
  status: "approved" | "done";      // 'done' si wallet (misma TX)
  amountBob: string;
  credited: boolean;                 // true solo en wallet
};

export async function approveRefundRequest(
  db: PoolClient,
  input: { refundId: string; actorUserId: string; externalRef?: string | null; ip: string | null },
): Promise<ApproveRefundResult>;
```

```ts
// src/features/payments/lib/reject-refund.ts
export type RejectRefundResult = { refundId: string; status: "rejected" };

export async function rejectRefundRequest(
  db: PoolClient,
  input: { refundId: string; actorUserId: string; reason: string; ip: string | null },
): Promise<RejectRefundResult>;
```

**Por qué `externalRef` opcional en approve:** Admin ORD lo envía al aprobar un invitado (`specs/admin/spec.md:164`). Se **persiste en `approved`** pero **no** cierra el refund; el `done` sigue siendo de `adminMarkRefundDone` (AC-R-06). Si el dev elige Q2/AC-ORD-9 alternativo (done directo), cambia solo este bloque.

## 4. Dominio puro — `refund-state.ts`

Sin `pg`, sin `Date.now()` (el tiempo entra por parámetro) ⇒ **mutation-friendly**.

```ts
export type RefundStatus = "requested" | "approved" | "done" | "rejected";

export type Transition =
  | { ok: true; next: RefundStatus }
  | { ok: false; code: "REFUND_ALREADY_PROCESSED" | "REFUND_ACTION_NOT_ALLOWED" };

export function planApprove(input: {
  status: RefundStatus;
  destination: "wallet" | "original_method";
  orderHasUser: boolean;
}): Transition | { ok: true; next: RefundStatus; credit: boolean };

export function planReject(input: { status: RefundStatus; reason: string }): Transition;

/** AC-R-08: suma de activos + candidato no puede superar lo pagado. */
export function exceedsPaid(input: {
  activeSumBob: string;
  candidateBob: string;
  paidBob: string;
}): boolean;
```

Reglas (una sola fuente, testeable sin BD):

- `planApprove`: `status != 'requested'` ⇒ `REFUND_ALREADY_PROCESSED`. `destination='wallet'` ≠ `orderHasUser` ⇒ `REFUND_ACTION_NOT_ALLOWED`. `wallet` ⇒ `{next:'done', credit:true}`; `original_method` ⇒ `{next:'approved', credit:false}`.
- `planReject`: `status` en `done|rejected` ⇒ `REFUND_ALREADY_PROCESSED`; `reason.trim()` vacío o > 300 ⇒ `REFUND_REJECT_REASON_REQUIRED`; si no `{next:'rejected'}`.
- `exceedsPaid`: comparación decimal por **string** reusando `compareDecimals` (`money.ts:44-53`). Suma con `BigInt` exacto, nunca `Number`.

`compareDecimals` ya existe: **se reusa**, no se duplica (`codegraph.mdc` → «antes de crear un helper»).

## 5. Casos de uso — flujo feliz y límites de transacción

### 5.1 `requestRefund`

```
1. validar input (allowlist: ignora amount/amountBob/destination/status)   [AC-R-04]
2. validar guestWhatsapp E.164 si requestedByUserId IS NULL               [AC-R-03]
3. idempotencia: SELECT refunds WHERE conversation_id=$1
     AND status IN ('requested','approved','done')  -> devolver refundId [AC-R-02]
4. SELECT orders ... FOR UPDATE                                            [AC-R-08 lock]
     - no existe -> REFUND_NOT_FOUND
     - status: se permite paid|cancelled (misma regla que createRefund:47)
5. elegir monto: order_item_id ? line_total : orders.total ; currency USD->BOB
6. tope: SUM(activos del pedido) + candidato <= payments.amount_bob (último confirmed)
     - excedido -> REFUND_EXCEEDS_PAID
7. INSERT refunds (status='requested', destination, amount_bob, reason,
     conversation_id, order_item_id, requested_by, guest_whatsapp)
8. RETURN requested
```

- **Límite de TX:** el llamador (Entrega-Chat) ya trae su `PoolClient`; `requestRefund` **no** abre ni cierra TX.
- **Sin ledger, sin `wallets`.** Si el `INSERT` viola `uq_refunds_one_active_per_conversation` (carrera) ⇒ re-leer y devolver el existente (idempotencia real, no `catch` mudo).

### 5.2 `approveRefundRequest`

```
1. SELECT order_id FROM refunds WHERE id=$1        (sin lock, para saber el orden)
     - no existe -> REFUND_NOT_FOUND
2. SELECT orders ... FOR UPDATE                    (lock #1 — orden FIJO)
3. SELECT refunds ... FOR UPDATE                   (lock #2)
4. planApprove(status, destination, orderHasUser)   -> Transition
5. destino wallet:
     a. INSERT wallets ON CONFLICT DO NOTHING
     b. UPDATE refunds SET status='done', approved_by/at, processed_by/at
          WHERE id=$1 AND status='requested'      (0 filas -> 409)
     c. INSERT wallet_ledger refund_credit idempotency_key='refund:<id>'
          (uq_ledger_one_credit_per_refund = última línea de defensa)
     d. INSERT audit_log refund.approve
6. destino original_method:
     a. UPDATE refunds SET status='approved', approved_by/at, external_ref
          WHERE id=$1 AND status='requested'
     b. INSERT audit_log refund.approve
```

- **Una sola TX**, propiedad del llamador (Admin ORD envuelve en su `runAdminMutation`, `admin-mutation.ts`).
- **Lock order fijo `orders` → `refunds`**: idéntico al que ya toma `createRefund:42`. Evita deadlock con `rejectHold`.
- **`wallets.balance` nunca se escribe desde la app**: lo mueve `wallet_apply_entry` (`0001:632-641`).
- **`credit` en wallet:** el paso 5b pasa de `requested` a `done` en una sola sentencia. La transición intermedia `approved` se registra en las columnas `approved_*`, no como estado observable (dos transiciones atómicas, AC-R-05).

### 5.3 `rejectRefundRequest`

```
1. SELECT order_id FROM refunds WHERE id=$1 -> no existe -> REFUND_NOT_FOUND
2. SELECT orders ... FOR UPDATE (lock #1)
3. SELECT refunds ... FOR UPDATE (lock #2)
4. planReject(status, reason)
5. UPDATE refunds SET status='rejected', processed_by/at WHERE id=$1 AND status IN ('requested','approved')
6. INSERT audit_log refund.reject {reason}       (motivo en audit, no en columna)
```

## 6. Errores de negocio ↔ `code`

| Situación | `code` | HTTP | ¿Existe en `codes.ts`? |
|---|---|---|---|
| `refundId` inexistente | `REFUND_NOT_FOUND` | 404 | **no** |
| Estado no decidible / carrera perdida | `REFUND_ALREADY_PROCESSED` | 409 | **no** |
| Destino vs tipo de pedido | `REFUND_ACTION_NOT_ALLOWED` | 409 | **no** |
| Rechazo sin motivo | `REFUND_REJECT_REASON_REQUIRED` | 422 | **no** |
| Tope excedido | `REFUND_EXCEEDS_PAID` | 409 | **no** (nuevo de esta fase) |
| Invitado manda whatsapp / input inválido | `REFUND_REQUEST_INVALID` | 422 | sí (`:65`) |
| Estado `approved` sin migración | `REFUND_STATE_UNSUPPORTED` | 422 | **no** (fail-closed) |
| Monto/destino manipulados | — | — | se **ignoran**, no se rechazan |

Los 6 códigos nuevos se agregan a `ERROR_HTTP_STATUS` y `defaultTitleForCode` (`codes.ts:94-128,166-200`).

## 7. Archivo compartido `src/lib/errors/codes.ts` (coordinación explícita)

- **No** está en `## Paths en scope` de esta spec **a propósito**: mientras esté `PENDIENTE`, el gate (`sdd-gate.mjs:168-181`) validaría esa spec para cualquier commit que toque `codes.ts` y bloquearía a las fases que ya lo editan (Admin ORD, Entrega-Chat).
- El **contrato** de códigos sí queda fijado en §6. La **edición** se hace en la unidad de apply que reclame el archivo; esa unidad (o la spec que la cubre) debe declararlo en su `## Paths en scope`.
- **Riesgo declarado:** hoy `specs/admin/spec.md` **no tiene** `## Paths en scope` (verificado), así que ningún commit de Admin pasaría el gate. Se reporta como bloqueo de `specs/admin`, no se compensa con prosa.

## 8. Mapa de tests

| Test | Archivo | Tipo | Cubre |
|---|---|---|---|
| Transiciones y tope | `tests/pagos/refund-state.test.ts` | unit puro | AC-R-07, AC-R-08, AC-R-10, AC-R-13 (dominio) |
| Property-based invariante | `tests/pagos/refund-state.test.ts` | property | AC-R-19 |
| Solicitud | `tests/pagos/refund-request.test.ts` | integración BD | AC-R-01..04 |
| Aprobar/rechazar | `tests/pagos/refund-approval.test.ts` | integración BD | AC-R-05..07, AC-R-09..11, AC-R-14, AC-R-16 |
| Concurrencia | `tests/pagos/refund-approval.test.ts` | BD real, N paralelo | AC-R-12, AC-R-13 |
| Recovery | `tests/pagos/refund-approval.test.ts` | BD real, fallo inyectado | AC-R-15 |
| Regresión | `tests/pagos/refunds.test.ts` | existente, sin edits | AC-R-20 |
| Contract test | `tests/pagos/refund-approval.test.ts` | contrato | AC-R-01, AC-R-05, AC-R-06 |
| Seguridad | `tests/pagos/refund-approval.test.ts` | authz | 401/403/404, mass assignment |

Harness: `scripts/pg-test-harness.mjs` (`withTestTransaction`, `ensureSchemaOnce`). **BD local 127.0.0.1** únicamente (`test-infra`); nunca VPS/prod.

## 9. Entrega escalonada con rollback (riesgo ALTO)

| Paso | Cambio | Verificación | Rollback |
|---|---|---|---|
| **P1** | `0011` (DDL aditivo) | `npm run test:pg` | `dbmate rollback` → `down` de §2 (pierde `approved_*`, no historial) |
| **P2** | `refund-state.ts` + tests puros + mutation | `test:pagos` + `mutation:pagos` | revertir el archivo (nadie lo importa aún) |
| **P3** | `requestRefund` | `test:pagos` | revertir archivo; la API del chat devuelve `PROVIDER_PORT_UNAVAILABLE` (fail-closed ya vigente) |
| **P4** | `approveRefundRequest` | `test:pagos` + concurrencia | revertir archivo; Admin ORD deja de poder aprobar (vuelve a la cola sin acción) |
| **P5** | `rejectRefundRequest` | `test:pagos` | idem P4 |
| **P6** | códigos en `codes.ts` (unidad que lo reclame) | `typecheck` + `test:pagos` | revertir líneas |

Ningún paso borra datos ni deja el sistema peor que antes: P1 es expand puro; P3–P5 son archivos nuevos sin consumidores hasta que Admin/Entrega los cableen.

## 10. Anti-sobreingeniería (lo que NO se hace)

- No se crea `RefundRepository` ni `UnitOfWork` abstracto: el repo pasa `PoolClient`.
- No se reescribe `money.ts`: `round_half_up` ya está (`money.ts:58-79`).
- No se migra el motivo del rechazo a columna: `audit_log` alcanza (AC-R-10).
- No se agrega estado `refunded` a `orders` ni se toca `payments.status`.

---

📚 Referencias: `spec.md`, `explore.md`, `patterns-by-layer.mdc`, `database/SKILL.md`, `error-contract/SKILL.md`, `mutation-testing/SKILL.md`, `test-infra/SKILL.md`, `backend-reference/references/data-safety.md` (señal: `0011` no borra datos).
