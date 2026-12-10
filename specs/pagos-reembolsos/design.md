# Design — `pagos-reembolsos`

> Fase: **sdd-design** · Fecha: 2026-12-08 · Spec: `spec.md` · Explore: `explore.md` · **SOLO SPECS** (no se escribe código ni migración).
> Riesgo **ALTO** (dinero) ⇒ entrega **escalonada con rollback por paso** (ver §9). Nunca big-bang.

> **Enmienda «reembolso por ítem» (2026-12-09):** reembolso por línea de `order_items`, una solicitud activa por ítem, tope por ítem con prorrateo puro (`refund-proration.ts`, mutation), `createRefund` por ítems exento del tope, notificación por el puerto `TransactionalEmail`. Evidencia de esquema: `refunds.order_item_id` **ya existe** (`0001_baseline.sql:571`, nullable) ⇒ **columna, no tabla hija** (justificado en §2); `uq_payments_one_confirmed` (`0001:429`) garantiza un único pago confirmado; `orders.status` no soporta `refunded` (`0001:286-287`) y el pedido **no** cambia de estado (AC-R-23).
>
> **Enmienda «cierre de huecos» (2026-12-10, SOLO SPECS):** (1) `0011` **dropea** `uq_refunds_one_active_per_conversation`; idempotencia = conversación + ítem (§2, §5.1). (2) Compuerta antifraude por `OrderReleasePort` (§3) y código nuevo `REFUND_ORDER_NOT_RELEASED`. (3) El **admin elige el destino** al aprobar (§3/§5.2); la solicitud nace con destino provisional. (4) Correo por **outbox** en la misma TX (§5). (5) `CHECK (order_item_id IS NOT NULL)` **no** se agrega en `0011`: va en `0013` con `NOT VALID` después de AC-R-22 (DP-2 cerrada, §2). (6) CFG antifraude: un control por columna editable (dueño `specs/admin`). (7) `rejectHold` **reutiliza** la solicitud activa del ítem con lock `orders → refunds` (§5.5, DP-1 cerrada).

## 1. Capas y archivos

El feature `payments` del repo usa `lib/` plano con `server-only` (`payments/lib/*.ts`), **no** `application/`+`domain/` (eso lo usan antifraude/entrega). **Se sigue el patrón existente** (`constitution.mdc` → «código existente»); la inconsistencia entre features se señala, no se corrige acá.

| Archivo | Rol | Capa | Nuevo |
|---|---|---|---|
| `src/features/payments/lib/refund-state.ts` | Transición de estado + clasificación de error + **tope por ítem**. **Puro**, sin `pg`. | Dominio | **sí** |
| `src/features/payments/lib/refund-proration.ts` | **Prorrateo puro** del pagado entre líneas (AC-R-21). Sin `pg`, sin `Date.now()`. | Dominio | **sí** |
| `src/features/payments/lib/request-refund.ts` | Caso de uso «crear solicitud» (adapter de `PaymentRefundPort`). | Use case | **sí** |
| `src/features/payments/lib/approve-refund.ts` | Caso de uso «aprobar» (wallet ⇒ acredita; invitado ⇒ `approved`). | Use case | **sí** |
| `src/features/payments/lib/reject-refund.ts` | Caso de uso «rechazar». | Use case | **sí** |
| `src/features/payments/ports/order-release-port.ts` | `OrderReleasePort`: ¿está el pedido liberado por antifraude? (AC-R-24). Interfaz pura, dueño Pagos. | Puerto | **sí** |
| `src/features/antifraud/adapters/order-release-port.ts` | Implementación del puerto reusando `findAssessmentDecision`/`findResolutionDecision` (dueño Antifraude). | Adapter | **sí** |
| `src/features/payments/lib/refunds.ts` | `createRefund` / `adminMarkRefundDone`. | Use case | **sí (comportamiento):** `adminMarkRefundDone` acepta `approved → done` (AC-R-06b); firma intacta |
| `src/features/payments/lib/money.ts` | `amountBobFromOrder` / `bobEquivalentFromUsd`. | Dominio | **no se toca** |
| `src/features/payments/lib/refund-policy.ts` | `resolveRefundDestination`. | Dominio | **no se toca** |
| `db/migrations/0011_pagos_reembolsos.sql` | Estado `approved`, `approved_by/at`, índices. | Infra | **sí** |

**Por qué no hay `repository`:** el repo pasa el `PoolClient` del llamador (Unit of Work explícito) — `createRefund(db, …)` es el precedente. Los casos de uso nuevos reciben `db: PoolClient` y no abren transacción.

## 2. Migración `0011_pagos_reembolsos.sql` (DDL propuesta, aditiva)

**DECISIÓN — columna vs tabla hija (enmienda por ítem):** la relación refund↔ítem es **columna** (`refunds.order_item_id`), no tabla hija. Razón con el esquema real: la columna **ya existe** en el baseline (`0001_baseline.sql:571`, nullable, FK a `order_items`) — el modelo de dominio desde `0001` ya contempla el refund de un ítem puntual, y `admin`/`entrega-chat` ya leen `oi.product_title AS item_title` vía `LEFT JOIN order_items oi ON oi.id = r.order_item_id` (`specs/admin/design.md:321`); una tabla hija `refund_items` duplicaría la relación, rompería ese JOIN vigente y complicaría el ledger (`wallet_ledger.refund_id` sigue apuntando a la fila de refund). El `NOT NULL` **no** se agrega: `createRefund` del flujo antifraude y `adminMarkRefundDone` operan con la fila existente y el costo de backfill no aporta invariante (el tope por ítem con `WHERE order_item_id IS NOT NULL` ya es cerrado); se declara como restricción de aplicación (`REFUND_ITEM_NOT_IN_ORDER` si falta).

**DECISIÓN — `CHECK (order_item_id IS NOT NULL) NOT VALID` (re-verificada 2026-12-10, cerrada):** **NO** se agrega en `0011`. Grep de llamadores de `createRefund`: único llamador productivo `antifraud/application/reject-hold.ts:99` y los tests; `createRefund` inserta **sin** `order_item_id` en sus dos ramas (`refunds.ts:66-75` wallet, `:102-107` guest). Un CHECK —aun `NOT VALID`— aplica a filas **nuevas** y rompería ese path hasta que AC-R-22 inserte por ítem. **Decidido:** va en la migración `0013_pagos_refund_item_not_null.sql` (dueña esta fase, aditiva) con `ALTER TABLE refunds ADD CONSTRAINT ck_refund_item_not_null CHECK (order_item_id IS NOT NULL) NOT VALID;` — sin backfill y **sin** `VALIDATE CONSTRAINT` (las filas históricas quedan `NULL` y eso es aceptado); `down` = `DROP CONSTRAINT IF EXISTS ck_refund_item_not_null`. **Precondición de apply:** AC-R-22 ya aplicado (todos los paths insertan con ítem); si se adelanta, `rejectHold` empieza a fallar.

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

-- Una solicitud ACTIVA por ÍTEM (enmienda por ítem): varias activas por pedido, de ítems
-- distintos. Es la ÚNICA invariante de unicidad de solicitudes.
CREATE UNIQUE INDEX IF NOT EXISTS uq_refunds_one_active_per_item
  ON refunds (order_item_id)
  WHERE order_item_id IS NOT NULL AND status IN ('requested', 'approved');

-- Enmienda «cierre de huecos»: se retira la unicidad por conversación de 0007
-- (una conversación order_issue por pedido produce varios refunds, uno por ítem).
-- NO se edita 0007; el down de 0011 la recrea.
DROP INDEX IF EXISTS uq_refunds_one_active_per_conversation;

-- Soporte del tope por ítem (AC-R-08): SUM de activos+done por línea.
CREATE INDEX IF NOT EXISTS ix_refunds_item_active
  ON refunds (order_item_id)
  WHERE order_item_id IS NOT NULL AND status IN ('requested', 'approved', 'done');

-- migrate:down
-- Recrea el índice de 0007. ABORTA si hay duplicados (dos activas de la misma conversación,
-- legales desde 0011): resolver a mano, sin borrar datos.
CREATE UNIQUE INDEX IF NOT EXISTS uq_refunds_one_active_per_conversation
  ON refunds (conversation_id)
  WHERE conversation_id IS NOT NULL AND status IN ('requested', 'done');
DROP INDEX IF EXISTS ix_refunds_item_active;
DROP INDEX IF EXISTS uq_refunds_one_active_per_item;
ALTER TABLE refunds DROP CONSTRAINT IF EXISTS ck_refund_approved,
  DROP COLUMN IF EXISTS approved_at,
  DROP COLUMN IF EXISTS approved_by;
ALTER TABLE refunds DROP CONSTRAINT IF EXISTS ck_refund_status;
ALTER TABLE refunds ADD CONSTRAINT ck_refund_status
  CHECK (status IN ('requested', 'done', 'rejected'));
```

**Correctitud contra el esquema real** (`database/SKILL.md` → verificación obligatoria):

- `refunds.id`, `order_id`, `payment_id`, **`order_item_id` (ya existe, `0001:571`)**, `conversation_id`, `amount_bob`, `destination`, `status`, `reason` (`0001:579`, nota del cliente), `processed_by`, `processed_at`, `external_ref`, `updated_at` — existen: `0001_baseline.sql:565-586`.
- ✅ `users(id)` — existe: `0001_baseline.sql` tabla `users` (PK `id`, referenciada por `refunds.requested_by:577`).
- ⚠️ **Nombre del CHECK de `status`:** `0001:574` es un `CHECK` **inline** sin nombre explícito ⇒ PG lo nombra `refunds_status_check`. El `down`/nombre puede variar si otra migración lo recreó; el DDL usa `DROP CONSTRAINT IF EXISTS` con **ambos** nombres candidatos y el apply verifica con `test:pg`. `test:pg` reconstruye desde cero: si el nombre real difiere, el gate lo muestra.
- ⚠️ **`uq_refunds_one_active_per_item` es nuevo en `0011`** (no depende de `0007`). El índice por conversación de `0007:58-60` (`requested|done`) **se dropea** en `0011` (DEC-6): con una conversación por pedido y varios refunds (uno por ítem), mantenerlo bloquearía la segunda solicitud. El `DROP INDEX` no borra filas; su `down` lo recrea y **falla cerrado** si ya hay dos activas de la misma conversación.
- Sin `NOT NULL`/`CHECK` nuevo sobre `order_item_id` **en `0011`** (DP-2 cerrada): `createRefund` inserta sin ítem hoy; el `CHECK … NOT VALID` va en `0013` después de AC-R-22, sin backfill.

**Orden de deploys:** `0011` es expand puro; el código nuevo (`approved`) requiere `0011` aplicada. Si el código llega antes, `requestRefund`/`approve` fallan cerrado con `REFUND_STATE_UNSUPPORTED` (nunca simulan). Ver §9.

**Datos destructivos en el `down`:** el `down` **borra** `approved_by`/`approved_at`, devuelve el CHECK sin `'approved'` y recrea el índice por conversación (que puede **fallar** si hay dos activas del mismo pedido). Aunque no toca dinero, sí borra la traza de quién aprobó (`data-safety.md` Regla 1): antes de correrlo sobre datos reales → **dump con timestamp** de `refunds` y **aviso del alcance** (cuántas filas `status='approved'` quedarían sin actor y cuántos pedidos tienen más de una activa). Guarda: si existe alguna fila `status='approved'` **o** duplicados por conversación, el rollback debe **abortar** — se resuelve a mano con OK del dev. El `up` no borra datos (solo un índice).

## 3. Contratos (firmas exactas)

```ts
// src/features/payments/lib/request-refund.ts
import type { PoolClient } from "pg";

export type RequestRefundInput = {
  conversationId: string;
  orderId: string;
  orderItemId: string;              // OBLIGATORIO (enmienda por ítem): pertenece al pedido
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
  orderRelease: OrderReleasePort,   // AC-R-24: la compuerta no se salta
): Promise<RequestRefundResult>;
```

```ts
// src/features/payments/ports/order-release-port.ts  (interfaz pura; impl dueño Antifraude)
export type OrderReleasePort = {
  /** true ⇔ última decisión `approved|delay_released` o `assessment|skipped` con outcome normal. */
  isReleasedForRefund(db: PoolClient, orderId: string): Promise<boolean>;
};
```

> El adapter vive en `antifraud/adapters/order-release-port.ts` y reusa `findAssessmentDecision`/`findResolutionDecision` (`antifraud/data/fraud-decisions.ts`). Dirección: `antifraud → payments` (ya existe) y `payments → payments/ports`; **nunca** `payments → antifraud` (evita el ciclo que `no-circular` marca error). Lo cablea el consumidor (adapter `PaymentRefundPort` de Entrega-Chat / unit de Admin).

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
  input: {
    refundId: string;
    actorUserId: string;
    destination: "wallet" | "original_method";  // lo elige el ADMIN (AC-R-07)
    externalRef?: string | null;                 // solo se persiste con original_method
    ip: string | null;
  },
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

**Por qué `destination` y `externalRef` en approve:** el admin elige **Acreditar a saldo** (`wallet`, solo registrado) o **Coordinar devolución** (`original_method`, registrado o invitado). Con `original_method` se persiste `external_ref` opcional pero **no** se cierra el refund; el `done` sigue siendo de `adminMarkRefundDone` ("Marcar devuelto", AC-R-06b). Con `wallet` el `external_ref` no aplica y la fila queda `done` en la misma TX.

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

/** AC-R-08: tope POR ÍTEM: suma de activos del ítem + candidato ≤ monto reembolsable de la línea. */
export function exceedsPaid(input: {
  itemActiveSumBob: string;         // SUM(amount_bob) del order_item_id en requested|approved|done
  candidateBob: string;
  itemRefundableBob: string;        // prorrateo (refund-proration.ts), ya capado
}): boolean;

/** AC-R-21 (puro, refund-proration.ts): monto reembolsable por línea; Σ mapa = paidBob exacto. */
export function refundableBobByLine(input: {
  lines: Array<{ itemId: string; lineTotal: string }>;
  paidBob: string;
  currency: "BOB" | "USD";
  fxRateToBob: string;
}): Record<string /*itemId*/, string>;

/** AC-R-24 (puro, refund-state.ts): compuerta antifraude. Entra la decisión efectiva ya leída. */
export function isReleasedForRefund(input: {
  latest: { kind: "assessment" | "skipped" | "assessment_failed" | "approved" | "delay_released" | "rejected"; outcome: "normal" | "demora" | "retencion" | null } | null;
}): boolean;
```

Reglas (una sola fuente, testeable sin BD):

- `planApprove`: `status != 'requested'` ⇒ `REFUND_ALREADY_PROCESSED`. `destination='wallet'` ≠ `orderHasUser` ⇒ `REFUND_ACTION_NOT_ALLOWED`. `wallet` ⇒ `{next:'done', credit:true}`; `original_method` ⇒ `{next:'approved', credit:false}`.
- `planReject`: `status` en `done|rejected` ⇒ `REFUND_ALREADY_PROCESSED`; `reason.trim()` vacío o > 300 ⇒ `REFUND_REJECT_REASON_REQUIRED`; si no `{next:'rejected'}`.
- `exceedsPaid`: comparación decimal por **string** reusando `compareDecimals` (`money.ts:44-53`). Suma con `BigInt` exacto, nunca `Number`.
- `refundableBobByLine` (AC-R-21): prorrateo por `line_total` con `BigInt` en centavos; resto del redondeo a la **última** línea; Σ = `paidBob` exacto (invariante property-based).
- `isReleasedForRefund` (AC-R-24): `latest === null` ⇒ `false`; `kind ∈ {approved, delay_released}` ⇒ `true`; `kind ∈ {assessment, skipped} && outcome === 'normal'` ⇒ `true`; cualquier otra combinación (demora, retencion, assessment_failed, rejected) ⇒ `false`. Determinista y mutation-friendly; la lectura de la fila la hace el adapter del puerto.

`compareDecimals` ya existe: **se reusa**, no se duplica (`codegraph.mdc` → «antes de crear un helper»).

## 5. Casos de uso — flujo feliz y límites de transacción

### 5.1 `requestRefund`

```
1. validar input (allowlist: ignora amount/amountBob/destination/status)   [AC-R-04]
2. validar guestWhatsapp E.164 si requestedByUserId IS NULL               [AC-R-03]
3. idempotencia: SELECT refunds WHERE conversation_id=$1 AND order_item_id=$2
     AND status IN ('requested','approved','done')  -> devolver refundId [AC-R-02]
3b. compuerta: orderRelease.isReleasedForRefund(db, orderId)                [AC-R-24]
     - false -> REFUND_ORDER_NOT_RELEASED (409); NO se inserta
4. SELECT orders ... FOR UPDATE                                            [AC-R-08 lock]
     - no existe -> REFUND_NOT_FOUND
     - status: se permite paid|cancelled (misma regla que createRefund:47)
5. SELECT order_items WHERE id=$orderItemId AND order_id=$orderId
     - 0 filas -> REFUND_ITEM_NOT_IN_ORDER (404, sin filtrar)            [AC-R-01]
6. monto de la línea: refundableBobByLine(...) -> mapa[itemId]           [AC-R-21]
7. tope por ítem: itemActiveSum + candidato <= línea                     [AC-R-08]
     - excedido o línea agotada -> REFUND_EXCEEDS_ITEM_PAID (409)
8. una activa por ítem: existe refund activo del order_item_id
     -> REFUND_ITEM_ALREADY_ACTIVE (409)                                 [AC-R-04b]
9. INSERT refunds (status='requested', destination, amount_bob, reason,
     conversation_id, order_item_id, requested_by, guest_whatsapp)
10. INSERT jobs (misma TX) dedup_key='refund:<id>:requested'             [AC-R-10b]
11. RETURN requested
```

- **Límite de TX:** el llamador (Entrega-Chat) ya trae su `PoolClient`; `requestRefund` **no** abre ni cierra TX.
- **Sin ledger, sin `wallets`.** Si el `INSERT` viola `uq_refunds_one_active_per_item` (carrera sobre el **mismo ítem**) ⇒ re-leer por `order_item_id`: misma conversación ⇒ devolver el existente (AC-R-02); otra conversación ⇒ `REFUND_ITEM_ALREADY_ACTIVE` (409). **No** existe ya índice por conversación: `0011` lo dropea; no hay rama de “violó el índice por conversación”.
- **Correo de estado (AC-R-10b):** `INSERT` en `jobs` **en la misma TX** con `dedup_key='refund:<id>:<status>'`; el worker que consume `jobs` envía por `TransactionalEmail` (dueño Checkout). La respuesta no depende del envío.

### 5.2 `approveRefundRequest`

```
1. SELECT order_id FROM refunds WHERE id=$1        (sin lock, para saber el orden)
     - no existe -> REFUND_NOT_FOUND
2. SELECT orders ... FOR UPDATE                    (lock #1 — orden FIJO)
3. SELECT refunds ... FOR UPDATE                   (lock #2)
4. planApprove(status, input.destination, orderHasUser)   -> Transition   [AC-R-07]
5. destino wallet (solo orderHasUser):
     a. INSERT wallets ON CONFLICT DO NOTHING
     b. UPDATE refunds SET status='done', destination='wallet',
          approved_by/at, processed_by/at
          WHERE id=$1 AND status='requested'      (0 filas -> 409)
     c. INSERT wallet_ledger refund_credit idempotency_key='refund:<id>'
          (uq_ledger_one_credit_per_refund = última línea de defensa)
     d. INSERT audit_log refund.approve
6. destino original_method (registrado o invitado):
     a. UPDATE refunds SET status='approved', destination='original_method',
          approved_by/at, external_ref
          WHERE id=$1 AND status='requested'
     b. INSERT audit_log refund.approve
7. INSERT jobs (misma TX) dedup_key='refund:<id>:<status>'               [AC-R-10b]
```

- **Una sola TX**, propiedad del llamador (Admin ORD envuelve en su `runAdminMutation`, `admin-mutation.ts`).
- **Lock order fijo `orders` → `refunds`**: idéntico al que ya toma `createRefund:42`. Evita deadlock con `rejectHold`.
- **`wallets.balance` nunca se escribe desde la app**: lo mueve `wallet_apply_entry` (`0001:632-641`).
- **`credit` en wallet:** el paso 5b pasa de `requested` a `done` en una sola sentencia. La transición intermedia `approved` se registra en las columnas `approved_*`, no como estado observable (dos transiciones atómicas, AC-R-05).
- **`destination` final:** se **persiste** en la fila al aprobar (sobrescribe el provisional de la solicitud). `wallet` exige `orderHasUser`; `original_method` vale para ambos; valor inválido ⇒ `VALIDATION_FAILED` antes de tocar la fila.

### 5.3 `rejectRefundRequest`

```
1. SELECT order_id FROM refunds WHERE id=$1 -> no existe -> REFUND_NOT_FOUND
2. SELECT orders ... FOR UPDATE (lock #1)
3. SELECT refunds ... FOR UPDATE (lock #2)
4. planReject(status, reason)
5. UPDATE refunds SET status='rejected', processed_by/at WHERE id=$1 AND status IN ('requested','approved')
6. INSERT audit_log refund.reject {reason}       (motivo en audit, no en columna)
7. INSERT jobs dedup_key='refund:<id>:rejected'                          [AC-R-10b]
```

### 5.4 `adminMarkRefundDone` (existente, transición ampliada)

```
1. SELECT refunds ... FOR UPDATE
     - no existe -> ORDER_NOT_FOUND (D1, no se toca)
     - destination <> 'original_method' -> FORBIDDEN
     - status = 'done' -> alreadyDone (200, D1)
     - status NOT IN ('requested','approved') -> REFUND_ALREADY_DONE
2. UPDATE refunds SET status='done', processed_by/at, external_ref
     WHERE id=$1 AND status IN ('requested','approved')
3. INSERT audit_log payments.refund.mark_done
4. INSERT jobs dedup_key='refund:<id>:done'                               [AC-R-10b]
```

Sin cambios de firma; `external_ref` sigue obligatorio y `requested` se conserva para filas históricas de `createRefund` invitado.

### 5.5 `createRefund` — rechazo de hold con reutilización (DP-1 cerrada)

```
1. SELECT orders ... FOR UPDATE                                  (lock #1 — orden FIJO)
     - status: paid|cancelled (regla vigente)
2. SELECT id FROM order_items WHERE order_id=$1                  (ítems del pedido)
3. SELECT id, status, order_item_id, amount_bob
     FROM refunds WHERE order_item_id = ANY($items)
       AND status IN ('requested','approved','done') FOR UPDATE  (lock #2)
4. monto por línea: refundableBobByLine(...)                     [AC-R-21]
5. por ítem:
   a. sin fila activa ni done  -> INSERT refunds(done, order_item_id, amount_bob)
   b. status='requested'       -> UPDATE ... SET status='done', processed_at=now()
                                  [usuario] INSERT wallet_ledger refund_credit
                                            idempotency_key='refund:<id>'
                                  [invitado] sin ledger
   c. status='approved'        -> UPDATE ... SET status='done', processed_at=now()
                                  SIN ledger (devolución manual ya coordinada)
   d. status='done'            -> no-op
   e. caso b/c: INSERT audit_log refund.done (actor_type='system')
6. INSERT jobs dedup_key='refund:<id>:done' por cada fila que pasó a done  [AC-R-10b]
```

- **Exento del tope por solicitud** en (a),(b),(c) (DECISIÓN DEV 4 / DEC-4).
- **Nunca dos filas del mismo ítem**: la reutilización evita el `INSERT` que violaría `uq_refunds_one_active_per_item`; la carrera entre dos rechazos del mismo pedido la corta el `FOR UPDATE` del pedido (idempotencia por AC-G4 de Antifraude).
- **Cero doble crédito**: el `UPDATE … WHERE status='requested'` es idempotente y `uq_ledger_one_credit_per_refund` es la última línea de defensa.
- **Orden de locks `orders → refunds`** idéntico a §5.2/§5.3/§5.4 (DEC-10): no hay deadlock entre el rechazo automático y la acción del admin sobre el mismo ítem.

## 6. Errores de negocio ↔ `code`

| Situación | `code` | HTTP | ¿Existe en `codes.ts`? |
|---|---|---|---|
| `refundId` inexistente | `REFUND_NOT_FOUND` | 404 | **no** |
| `orderItemId` fuera del pedido / ausente | `REFUND_ITEM_NOT_IN_ORDER` | 404 | **no** (nuevo, enmienda por ítem) |
| Ya hay solicitud activa del ítem | `REFUND_ITEM_ALREADY_ACTIVE` | 409 | **no** (nuevo) |
| Línea agotada / tope por ítem excedido | `REFUND_EXCEEDS_ITEM_PAID` | 409 | **no** (nuevo) |
| Pedido no liberado por antifraude (sin evaluación, demora, retención, rechazado) | `REFUND_ORDER_NOT_RELEASED` | 409 | **no** (nuevo, AC-R-24) |
| Estado no decidible / carrera perdida | `REFUND_ALREADY_PROCESSED` | 409 | **no** |
| Destino vs tipo de pedido | `REFUND_ACTION_NOT_ALLOWED` | 409 | **no** |
| Rechazo sin motivo | `REFUND_REJECT_REASON_REQUIRED` | 422 | **no** |
| Invitado manda whatsapp / input inválido | `REFUND_REQUEST_INVALID` | 422 | sí (`:65`) |
| Estado `approved` sin migración | `REFUND_STATE_UNSUPPORTED` | 422 | **no** (fail-closed) |
| Monto/destino manipulados | — | — | se **ignoran**, no se rechazan |

Los **9 códigos nuevos** se agregan a `ERROR_HTTP_STATUS` y `defaultTitleForCode` (`codes.ts:94-128,166-200`). `REFUND_ORDER_NOT_RELEASED` (AC-R-24) no cambia el status 409; su texto de usuario es genérico y **no** menciona antifraude. `REFUND_EXCEEDS_PAID` (global) **ya no existe en el alcance**: se reemplaza por `REFUND_EXCEEDS_ITEM_PAID` — la unidad que edite `codes.ts` no lo crea.

## 7. Archivo compartido `src/lib/errors/codes.ts` (coordinación explícita)

- **No** está en `## Paths in scope` de esta spec **a propósito**: `codes.ts` lo editan varias fases (Admin ORD, Entrega-Chat, Pagos); si esta spec lo reclamara, cualquier commit de otra fase quedaría validado contra ella. La **edición** la hace la unidad de apply que reclame el archivo y la declara en su propio scope.
- El **contrato** de códigos sí queda fijado en §6. La **edición** se hace en la unidad de apply que reclame el archivo; esa unidad (o la spec que la cubre) debe declararlo en su `## Paths en scope`.
- **Riesgo declarado:** hoy `specs/admin/spec.md` **no tiene** `## Paths en scope` (verificado), así que ningún commit de Admin pasaría el gate. Se reporta como bloqueo de `specs/admin`, no se compensa con prosa.

## 8. Mapa de tests

| Test | Archivo | Tipo | Cubre |
|---|---|---|---|
| Transiciones y tope por ítem | `tests/pagos/refund-state.test.ts` | unit puro | AC-R-07, AC-R-08, AC-R-10, AC-R-13 (dominio) |
| Prorrateo puro + property | `tests/pagos/refund-proration.test.ts` | unit puro + property | AC-R-21 (Σ líneas = pagado, resto a la última) |
| Property-based invariante | `tests/pagos/refund-state.test.ts` | property | AC-R-19 |
| Solicitud por ítem | `tests/pagos/refund-request.test.ts` | integración BD | AC-R-01..04b |
| Aprobar/rechazar | `tests/pagos/refund-approval.test.ts` | integración BD | AC-R-05..07, AC-R-09..11, AC-R-14, AC-R-16 |
| Concurrencia por ítem | `tests/pagos/refund-request.test.ts` + `refund-approval.test.ts` | BD real, N paralelo | AC-R-04b (mismo ítem ⇒ 1 + 409; ítems distintos ⇒ 2), AC-R-12, AC-R-13 |
| Compuerta antifraude | `tests/pagos/refund-release.test.ts` | unit puro (`isReleasedForRefund`) + integración (adapter falso) | AC-R-24 |
| Outbox de correo | `tests/pagos/refund-notification.test.ts` | integración: `jobs` en la misma TX + worker falso | AC-R-10b, AC-R-10c (sin motivo interno) |
| Recovery | `tests/pagos/refund-approval.test.ts` | BD real, fallo inyectado | AC-R-15 |
| Regresión + createRefund por ítems | `tests/pagos/refunds.test.ts` | existente, asserts actualizados por AC-R-20 | AC-R-20, AC-R-22, AC-R-23 |
| Contract test | `tests/pagos/refund-approval.test.ts` | contrato | AC-R-01, AC-R-05, AC-R-06 |
| Seguridad | `tests/pagos/refund-approval.test.ts` | authz | 401/403/404, mass assignment, IDOR de ítem |

Harness: `scripts/pg-test-harness.mjs` (`withTestTransaction`, `ensureSchemaOnce`). **BD local 127.0.0.1** únicamente (`test-infra`); nunca VPS/prod.

## 9. Entrega escalonada con rollback (riesgo ALTO)

| Paso | Cambio | Verificación | Rollback |
|---|---|---|---|
| **P1** | `0011` (DDL aditivo + `DROP INDEX` del índice de `0007`) | `npm run test:pg` | `dbmate rollback` → `down` de §2 (recrea el índice; **aborta** si hay duplicados por conversación; pierde `approved_*`, no historial) |
| **P2** | `refund-state.ts` + `refund-proration.ts` + tests puros + mutation | `test:pagos` + `mutation:pagos` | revertir los archivos (nadie los importa aún) |
| **P3** | `requestRefund` | `test:pagos` | revertir archivo; la API del chat devuelve `PROVIDER_PORT_UNAVAILABLE` (fail-closed ya vigente) |
| **P4** | `approveRefundRequest` (con `destination`) + `adminMarkRefundDone` ampliado | `test:pagos` + concurrencia | revertir archivos; Admin ORD deja de poder aprobar (vuelve a la cola sin acción) |
| **P5** | `rejectRefundRequest` | `test:pagos` | idem P4 |
| **P6** | códigos en `codes.ts` (unidad que lo reclame) | `typecheck` + `test:pagos` | revertir líneas |

Ningún paso borra datos ni deja el sistema peor que antes: P1 es expand puro; P3–P5 son archivos nuevos sin consumidores hasta que Admin/Entrega los cableen.

## 10. Anti-sobreingeniería (lo que NO se hace)
- No se crea `RefundRepository` ni `UnitOfWork` abstracto: el repo pasa `PoolClient`.
- No se reescribe `money.ts`: `round_half_up` ya está (`money.ts:58-79`).
- No se migra el motivo del rechazo a columna: `audit_log` alcanza (AC-R-10).
- No se agrega estado `refunded` a `orders` ni se toca `payments.status` (AC-R-23: el enum no lo soporta y el pedido no cambia de estado).
- No se crea tabla hija `refund_items`: la columna `refunds.order_item_id` del baseline alcanza (§2, DEC).
- No se agrega un segundo puerto de correo: la notificación usa el `TransactionalEmail` existente vía outbox (AC-R-10b).
- `CHECK (order_item_id IS NOT NULL)` **no** va en `0011`; en `0013` con `NOT VALID` y solo después de AC-R-22 (DP-2 cerrada).
- Pagos **no** consulta `fraud_decisions` ni importa `features/antifraud`: lee por `OrderReleasePort` (AC-R-24).
- No se crea un índice nuevo por conversación: se elimina el de `0007`; la unicidad es por ítem (DEC-6).

---

📚 Referencias: `spec.md`, `explore.md`, `patterns-by-layer.mdc`, `database/SKILL.md`, `error-contract/SKILL.md`, `mutation-testing/SKILL.md`, `test-infra/SKILL.md`, `backend-reference/references/data-safety.md` (señal: `0011` no borra datos).
