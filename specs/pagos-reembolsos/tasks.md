# Tasks — `pagos-reembolsos`

> Fase: **sdd-tasks** · Fecha: 2026-12-08 · Diseño: `design.md` · **SOLO SPECS** (nada de esto está implementado).
> Orden = orden de merge. Cada unidad es un commit propio verificado (`npm run sdd:verify` por commit: el recibo se ata a árbol+HEAD).
> Migración reservada: **`0011_pagos_reembolsos.sql`**.

## Convenciones

- `db: PoolClient` del llamador (Unit of Work del consumidor). Los casos de uso **no** abren TX.
- Lock order **`orders` → `refunds`**, siempre (design §5).
- Prohibido `any`/cast para tapar el typecheck; prohibido editar asserts existentes.

---

## U0 — Migración `0011` (expand puro)

- [ ] **T0.1 — Crear `db/migrations/0011_pagos_reembolsos.sql`** con el DDL de `design.md` §2: `ck_refund_status` con `'approved'`, `approved_by`/`approved_at`, `ck_refund_approved`, índice por conversación ampliado, `ix_refunds_order_active`. `down` completo.
  - **Verifica:** `npm run test:pg` (reconstruye desde cero), `npm run test:migrations`.
  - **Ojo:** si `0007` no está aplicada, `DROP INDEX IF EXISTS uq_refunds_one_active_per_conversation` es no-op y el `CREATE` del índice queda igual. Idempotente.
  - **`down` con datos:** borra la traza `approved_*` ⇒ dump previo + aviso del alcance; abortar si hay filas `status='approved'` (design §2, `data-safety.md` Regla 1).
  - **AC:** AC-R-18.
- [ ] **T0.2 — Nombre real del CHECK de `status`.** Confirmar contra BD (`\d refunds`) el nombre que PG asignó al CHECK inline de `0001:574`; ajustar los `DROP CONSTRAINT IF EXISTS` del `up`/`down`.
  - **AC:** AC-R-18.

**Commit U0** — pathspec: `db/migrations/0011_pagos_reembolsos.sql`

---

## U1 — Dominio puro

- [ ] **T1.1 — `src/features/payments/lib/refund-state.ts`**: `planApprove`, `planReject`, `exceedsPaid` (design §4). Sin `pg`, sin `Date.now()`. Reusar `compareDecimals` de `money.ts`.
  - **AC:** AC-R-07, AC-R-08, AC-R-10, AC-R-13, AC-R-19.
- [ ] **T1.2 — `tests/pagos/refund-state.test.ts`**: tabla de transiciones (todas las combinaciones estado×destino×orderHasUser), tope con decimales límite (igual, un centavo arriba/abajo), property-based del invariante (saldo/estado terminal idempotente).
  - **Verifica:** `npm run test:pagos`.
  - **AC:** AC-R-07, AC-R-08, AC-R-10, AC-R-13, AC-R-19.
- [ ] **T1.3 — Mutation acotado**: `npx stryker run --mutate "src/features/payments/lib/refund-state.ts" --incremental` (o config `stryker.reembolsos.config.json`). Sin mutantes vivos en la guarda de tope ni en la transición.
  - **AC:** Testing nivel 3 (mutation).

**Commit U1** — pathspec: `src/features/payments/lib/refund-state.ts`, `tests/pagos/refund-state.test.ts`

---

## U2 — `requestRefund`

- [ ] **T2.1 — `src/features/payments/lib/request-refund.ts`**: flujo de `design.md` §5.1. Allowlist de input, E.164 del invitado, idempotencia por conversación, lock de `orders`, monto por ítem o total, tope contra `payments.amount_bob`.
  - Degradación: si `refunds.guest_whatsapp` no existe (`0007` ausente), no persistir y no romper (detectar por `error.code === '42703'` **una vez**).
  - **AC:** AC-R-01..04, AC-R-08, AC-R-09.
- [ ] **T2.2 — `tests/pagos/refund-request.test.ts`**: registrado USD→BOB con fx fijo (`69.60` como `refunds.test.ts:113`), invitado sin ledger, idempotencia (2 llamadas ⇒ 1 fila), `rejected` previo permite reintentar, tope excedido ⇒ 409, campo `amount` en input ⇒ ignorado.
  - **Verifica:** `npm run test:pagos`.
  - **AC:** AC-R-01..04, AC-R-08.

**Commit U2** — pathspec: `src/features/payments/lib/request-refund.ts`, `tests/pagos/refund-request.test.ts`

---

## U3 — `approveRefundRequest`

- [ ] **T3.1 — `src/features/payments/lib/approve-refund.ts`**: flujo de `design.md` §5.2. Wallet ⇒ `done` + ledger + audit en la misma TX; invitado ⇒ `approved` + audit.
  - **AC:** AC-R-05, AC-R-06, AC-R-07, AC-R-12, AC-R-14, AC-R-16.
- [ ] **T3.2 — `tests/pagos/refund-approval.test.ts` (aprobación)**: wallet acredita 1 asiento y el saldo sube exacto; invitado sin ledger; destino incompatible ⇒ 409; inexistente ⇒ 404; approve repetido ⇒ 409 sin segundo asiento.
  - **Verifica:** `npm run test:pagos`.
  - **AC:** AC-R-05, AC-R-06, AC-R-07, AC-R-13, AC-R-14.
- [ ] **T3.3 — Concurrencia (BD real)**: 2 `approveRefundRequest` en paralelo sobre el mismo `refundId` ⇒ `wallet_ledger` con **1** fila, `SUM(amount) = amount_bob`, un 200 y un 409.
  - **AC:** AC-R-12, AC-R-13.
- [ ] **T3.4 — Recovery de fallo parcial**: inyectar fallo entre el `UPDATE refunds` y el `INSERT wallet_ledger` ⇒ `refunds.status` y `wallets.balance` intactos.
  - **AC:** AC-R-15.

**Commit U3** — pathspec: `src/features/payments/lib/approve-refund.ts`, `tests/pagos/refund-approval.test.ts`

---

## U4 — `rejectRefundRequest`

- [ ] **T4.1 — `src/features/payments/lib/reject-refund.ts`**: flujo de `design.md` §5.3. Motivo 1..300 en `audit_log`, sin columna nueva.
  - **AC:** AC-R-10, AC-R-11, AC-R-16.
- [ ] **T4.2 — Tests de rechazo** (mismo archivo `refund-approval.test.ts`): rechazo ok + audit con `{reason}`; motivo vacío/301 ⇒ 422; rechazar un `done` ⇒ 409; rechazo libera el tope (nueva solicitud pasa).
  - **Verifica:** `npm run test:pagos`.
  - **AC:** AC-R-10, AC-R-11, AC-R-13.

**Commit U4** — pathspec: `src/features/payments/lib/reject-refund.ts`, `tests/pagos/refund-approval.test.ts`

---

## U5 — Contrato de errores + seguridad

- [ ] **T5.1 — Códigos** en `src/lib/errors/codes.ts`: `REFUND_NOT_FOUND` (404), `REFUND_ALREADY_PROCESSED` (409), `REFUND_ACTION_NOT_ALLOWED` (409), `REFUND_REJECT_REASON_REQUIRED` (422), `REFUND_EXCEEDS_PAID` (409), `REFUND_STATE_UNSUPPORTED` (422) + títulos. **Archivo compartido:** la unidad de apply que lo edite lo declara en su `## Paths en scope` (design §7). No tocar `REFUND_ALREADY_DONE` ni `REFUND_REQUEST_INVALID`.
  - **Verifica:** `npx tsc --noEmit`.
  - **AC:** AC-R-17.
- [ ] **T5.2 — Seguridad**: sin sesión ⇒ 401, rol no admin ⇒ 403, `refundId` ajeno ⇒ 404 sin filtrar, campo extra ⇒ ignorado.
  - **AC:** Testing → tests de seguridad.

**Commit U5** — pathspec: `src/lib/errors/codes.ts`, `tests/pagos/refund-approval.test.ts`

---

## U6 — Cierre de la fase

- [ ] **T6.1 — Regresión**: `npm run test:pagos` completo con `tests/pagos/refunds.test.ts` **sin edits** (AC-R-20) y `npm run test:antifraud` (reject-hold intacto).
- [ ] **T6.2 — Verify**: `npm run sdd:verify` verde sobre el árbol final; `npm run sdd:arch`.

## Dependencias que deben resolverse ANTES de aplicar

| # | Dependencia | Dueño | Consecuencia si falta |
|---|---|---|---|
| 1 | `0007_entrega_chat.sql` aplicada | Entrega-Chat | `guest_whatsapp` y el índice por conversación no existen (U2 degrada) |
| 2 | Reconciliar `specs/admin` AC-ORD-9 (aprobación de invitado: `approved` vs `done` directo) | Admin ORD | Admin implementaría la semántica vieja y el contrato diverge |
| 3 | `specs/admin` con `## Paths en scope` | Admin ORD | Ningún commit de Admin pasa el gate |
| 4 | Códigos en `codes.ts` reclamados por una spec aprobada | Admin ORD / esta fase | Gate bloquea el commit de U5 |

## Fuera de alcance (no se implementa acá)

- UI/route de Admin ORD (`/admin/pedidos/reembolsos`).
- Adapter HTTP del chat para `requestRefund`.
- Cualquier reembolso por pasarela.
- Modificar `createRefund`, `adminMarkRefundDone`, `rejectHold`.

---

📚 Referencias: `design.md`, `spec.md`, `explore.md`, `constitution-fases.md` (nivel 3), `database/SKILL.md`, `mutation-testing/SKILL.md`, `test-infra/SKILL.md`.
