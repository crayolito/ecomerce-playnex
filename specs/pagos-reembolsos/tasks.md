# Tasks — `pagos-reembolsos`

> Fase: **sdd-tasks** · Fecha: 2026-12-08 · Diseño: `design.md` · **SOLO SPECS** (nada de esto está implementado).
> Orden = orden de merge. Cada unidad es un commit propio verificado (`npm run sdd:verify` por commit: el recibo se ata a árbol+HEAD).
> Migración reservada: **`0011_pagos_reembolsos.sql`**.
> **Enmienda «reembolso por ítem» (2026-12-09):** reembolso por línea, una activa por ítem, prorrateo puro con mutation, `createRefund` por ítems (exento del tope), notificación por `TransactionalEmail`.
> **Enmienda «cierre de huecos» (2026-12-10):** `0011` dropea el índice por conversación de `0007`; idempotencia = conversación + ítem; compuerta antifraude por `OrderReleasePort` (código `REFUND_ORDER_NOT_RELEASED`); destino elegido por el admin al aprobar (`wallet|original_method`) + "Marcar devuelto" (approved→done); correo por **outbox** en la misma TX; **no** se agrega `CHECK (order_item_id IS NOT NULL)` en `0011` (va en `0013`, DP-2 cerrada); `rejectHold` reutiliza la solicitud activa (DP-1 cerrada).

## Convenciones

- `db: PoolClient` del llamador (Unit of Work del consumidor). Los casos de uso **no** abren TX.
- Lock order **`orders` → `refunds`**, siempre (design §5).
- Prohibido `any`/cast para tapar el typecheck; prohibido editar asserts existentes **salvo** lo declarado en AC-R-20 (asserts que fijan una fila global / monto global de `createRefund` se actualizan a Σ por ítem = mismo monto, con la guarda financiera intacta).

---

## U0 — Migración `0011` (expand puro)

- [ ] **T0.1 — Crear `db/migrations/0011_pagos_reembolsos.sql`** con el DDL de `design.md` §2: `ck_refund_status` con `'approved'`, `approved_by`/`approved_at`, `ck_refund_approved`, **`DROP INDEX IF EXISTS uq_refunds_one_active_per_conversation`** (el de `0007`; no se edita `0007`), índice único **`uq_refunds_one_active_per_item`** e `ix_refunds_item_active` (tope por ítem). `down` completo que **recrea** el índice por conversación. **No** agrega `CHECK (order_item_id IS NOT NULL)` (DP-2).
  - **Verifica:** `npm run test:pg` (reconstruye desde cero), `npm run test:migrations`.
  - **Ojo:** `down` **aborta** si hay duplicados por conversación (dos activas del mismo pedido, legales desde `0011`); se resuelve a mano, sin borrar datos.
  - **`down` con datos:** borra la traza `approved_*` ⇒ dump previo + aviso del alcance; abortar si hay filas `status='approved'` (design §2, `data-safety.md` Regla 1).
  - **AC:** AC-R-18.
- [ ] **T0.2 — Nombre real del CHECK de `status`.** Confirmar contra BD (`\d refunds`) el nombre que PG asignó al CHECK inline de `0001:574`; ajustar los `DROP CONSTRAINT IF EXISTS` del `up`/`down`.
  - **AC:** AC-R-18.
- [ ] **T0.3 — Test de migración del índice.** `up` deja solo `uq_refunds_one_active_per_item` (el de `0007` ya no existe); `down` recrea `uq_refunds_one_active_per_conversation`; con 2 refunds activos de la misma conversación el `down` **falla** (no borra filas).
  - **Verifica:** `npm run test:migrations` + `npm run test:pg`.
  - **AC:** AC-R-18.

**Commit U0** — pathspec: `db/migrations/0011_pagos_reembolsos.sql`

---

## U1 — Dominio puro

- [ ] **T1.1 — `src/features/payments/lib/refund-state.ts`**: `planApprove`, `planReject`, `exceedsPaid` (tope por ítem, design §4). Sin `pg`, sin `Date.now()`. Reusar `compareDecimals` de `money.ts`.
  - **AC:** AC-R-07, AC-R-08, AC-R-10, AC-R-13, AC-R-19.
- [ ] **T1.2 — `src/features/payments/lib/refund-proration.ts`** (nuevo, puro): `refundableBobByLine` (design §4): prorrateo por `line_total`, `BigInt` en centavos, resto del redondeo a la **última** línea, Σ = `paidBob` exacto; `Σ line_total = 0` ⇒ error tipado.
  - **AC:** AC-R-21.
- [ ] **T1.3 — `tests/pagos/refund-state.test.ts`**: tabla de transiciones (todas las combinaciones estado×destino×orderHasUser), tope por ítem con decimales límite (igual, un centavo arriba/abajo), property-based del invariante (saldo/estado terminal idempotente).
  - **Verifica:** `npm run test:pagos`.
  - **AC:** AC-R-07, AC-R-08, AC-R-10, AC-R-13, AC-R-19.
- [ ] **T1.4 — `tests/pagos/refund-proration.test.ts`**: property-based Σ líneas = pagado (resto a la última), línea única, líneas desiguales, BOB y USD con fx congelado, `line_total=0` global ⇒ error.
  - **AC:** AC-R-21.
- [ ] **T1.5 — Mutation acotado**: `npx stryker run --mutate "src/features/payments/lib/refund-state.ts,src/features/payments/lib/refund-proration.ts"` (o config `stryker.reembolsos.config.json`). Sin mutantes vivos en la guarda de tope, en la transición ni en el prorrateo.
  - **AC:** Testing nivel 3 (mutation).

**Commit U1** — pathspec: `src/features/payments/lib/refund-state.ts`, `src/features/payments/lib/refund-proration.ts`, `tests/pagos/refund-state.test.ts`, `tests/pagos/refund-proration.test.ts`

---

## U2 — `requestRefund`

- [ ] **T2.1 — `src/features/payments/ports/order-release-port.ts`** (interfaz) + cableado del adapter de Antifraude (lo implementa `specs/antifraude`): `isReleasedForRefund(db, orderId)` con la regla determinista de AC-R-24. Pagos **no** importa `features/antifraud`.
  - **AC:** AC-R-24.
- [ ] **T2.2 — `src/features/payments/lib/request-refund.ts`**: flujo de `design.md` §5.1. Allowlist de input, E.164 del invitado, **compuerta antifraude por `OrderReleasePort`**, idempotencia **conversación + ítem**, lock de `orders`, **ítem obligatorio del pedido**, monto por prorrateo de línea, tope por ítem, una activa por ítem (re-leer por ítem en carrera; sin rama de índice por conversación).
  - Degradación: si `refunds.guest_whatsapp` no existe (`0007` ausente), no persistir y no romper (detectar por `error.code === '42703'` **una vez**).
  - **AC:** AC-R-01..04b, AC-R-08, AC-R-09, AC-R-24.
- [ ] **T2.3 — `tests/pagos/refund-request.test.ts`**: registrado USD→BOB con fx fijo (`69.60` como `refunds.test.ts:113`), invitado sin ledger, idempotencia (2 llamadas mismo ítem ⇒ 1 fila), `rejected` previo permite reintentar, dos ítems del mismo pedido ⇒ 2 solicitudes, línea agotada ⇒ 409, `orderItemId` de otro pedido ⇒ `REFUND_ITEM_NOT_IN_ORDER`, campo `amount` en input ⇒ ignorado.
  - **Verifica:** `npm run test:pagos`.
  - **AC:** AC-R-01..04b, AC-R-08.
- [ ] **T2.4 — Concurrencia por ítem (BD real)**: 2 solicitudes paralelas del **mismo ítem y misma conversación** ⇒ 1 fila (mismo `refundId`); 2 de **ítems distintos** ⇒ 2 filas (DEC-2).
  - **AC:** AC-R-02, AC-R-04b.
- [ ] **T2.5 — `tests/pagos/refund-release.test.ts`**: `isReleasedForRefund` (unit) + integración con adapter falso: sin decisión / demora / retención / assessment_failed / rejected ⇒ `REFUND_ORDER_NOT_RELEASED` y 0 filas; normal / skipped / approved / delay_released ⇒ crea; el `detail` no menciona antifraude.
  - **Verifica:** `npm run test:pagos`.
  - **AC:** AC-R-24.

**Commit U2** — pathspec: `src/features/payments/ports/order-release-port.ts`, `src/features/payments/lib/request-refund.ts`, `tests/pagos/refund-request.test.ts`, `tests/pagos/refund-release.test.ts`

---

## U3 — `approveRefundRequest`

- [ ] **T3.1 — `src/features/payments/lib/approve-refund.ts`**: flujo de `design.md` §5.2. `destination` **obligatorio** y elegido por el admin: `wallet` (solo registrado) ⇒ `done` + ledger + audit + `destination` persistido en la misma TX; `original_method` (registrado o invitado) ⇒ `approved` + audit.
  - **AC:** AC-R-05, AC-R-06, AC-R-07, AC-R-12, AC-R-14, AC-R-16.
- [ ] **T3.2 — `tests/pagos/refund-approval.test.ts` (aprobación)**: `wallet` acredita 1 asiento y el saldo sube exacto; `original_method` sin ledger (registrado **y** invitado); `wallet` sobre invitado ⇒ 409; `destination` inválido ⇒ 422; inexistente ⇒ 404; approve repetido ⇒ 409 sin segundo asiento; el `destination` final queda persistido.
  - **Verifica:** `npm run test:pagos`.
  - **AC:** AC-R-05, AC-R-06, AC-R-07, AC-R-13, AC-R-14.
- [ ] **T3.3 — Concurrencia (BD real)**: 2 `approveRefundRequest` en paralelo sobre el mismo `refundId` ⇒ `wallet_ledger` con **1** fila, `SUM(amount) = amount_bob`, un 200 y un 409.
  - **AC:** AC-R-12, AC-R-13.
- [ ] **T3.4 — Recovery de fallo parcial**: inyectar fallo entre el `UPDATE refunds` y el `INSERT wallet_ledger` ⇒ `refunds.status` y `wallets.balance` intactos.
  - **AC:** AC-R-15.
- [ ] **T3.5 — `adminMarkRefundDone` (approved → done)**: aceptar `requested|approved` (firma intacta), seguir exigiendo `external_ref` y `destination='original_method'`; `done` ⇒ `alreadyDone` (D1); encolar el job `refund:<id>:done`.
  - **Verifica:** `npm run test:pagos`.
  - **AC:** AC-R-06b, AC-R-10b.
- [ ] **T3.6 — `createRefund` con solicitud activa (DP-1 cerrada, design §5.5)**: en `refunds.ts`, mismo lock `orders → refunds` y por ítem: sin fila ⇒ alta `done`; `requested` ⇒ `UPDATE … done` + ledger `refund_credit` con `idempotency_key='refund:<id>'` (solo con usuario); `approved` ⇒ `UPDATE … done` **sin** ledger; `done` ⇒ no-op; `audit_log refund.done` `actor_type='system'`; job `refund:<id>:done` en la misma TX. Firma **intacta**.
  - **Verifica:** `npm run test:pagos`.
  - **AC:** AC-R-22.

**Commit U3** — pathspec: `src/features/payments/lib/approve-refund.ts`, `src/features/payments/lib/refunds.ts`, `tests/pagos/refund-approval.test.ts`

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

- [ ] **T5.1 — Códigos** en `src/lib/errors/codes.ts`: `REFUND_NOT_FOUND` (404), `REFUND_ITEM_NOT_IN_ORDER` (404), `REFUND_ITEM_ALREADY_ACTIVE` (409), `REFUND_EXCEEDS_ITEM_PAID` (409), `REFUND_ORDER_NOT_RELEASED` (409), `REFUND_ALREADY_PROCESSED` (409), `REFUND_ACTION_NOT_ALLOWED` (409), `REFUND_REJECT_REASON_REQUIRED` (422), `REFUND_STATE_UNSUPPORTED` (422) + títulos. **Archivo compartido:** la unidad de apply que lo edite lo declara en su `## Paths en scope` (design §7). `REFUND_EXCEEDS_PAID` (global) **no se crea**. No tocar `REFUND_ALREADY_DONE` ni `REFUND_REQUEST_INVALID`.
  - **Verifica:** `npx tsc --noEmit`.
  - **AC:** AC-R-17.
- [ ] **T5.2 — Seguridad**: sin sesión ⇒ 401, rol no admin ⇒ 403, `refundId` ajeno ⇒ 404 sin filtrar, `orderItemId` ajeno ⇒ `REFUND_ITEM_NOT_IN_ORDER` sin filtrar (IDOR), campo extra ⇒ ignorado.
  - **AC:** Testing → tests de seguridad.

**Commit U5** — pathspec: `src/lib/errors/codes.ts`, `tests/pagos/refund-approval.test.ts`

---

## U6 — Cierre de la fase

- [ ] **T6.1 — Regresión**: `npm run test:pagos` completo con `tests/pagos/refunds.test.ts` (asserts actualizados solo por AC-R-20: fila global → Σ por ítem) y `npm run test:antifraud` (reject-hold con reutilización de AC-R-22, exento del tope).
- [ ] **T6.1b — Integración del rechazo de hold (DP-1 cerrada, AC-R-22 + AC-A3)**: `tests/antifraude/reject-hold` — ítem con `requested` de **usuario** ⇒ **1** fila (`requested→done`), **1** asiento `refund_credit`, **0** inserciones nuevas; `requested` de **invitado** ⇒ `done` sin ledger; `approved` ⇒ `done` sin ledger nuevo y sin segunda fila; `done` ⇒ no-op; sin fila ⇒ alta; dos rechazos concurrentes del mismo pedido ⇒ un solo efecto (lock `orders → refunds`).
  - **AC:** AC-R-22.
- [ ] **T6.1c — Migración `0013` (DP-2 cerrada)**: `db/migrations/0013_pagos_refund_item_not_null.sql` con `CHECK (order_item_id IS NOT NULL) NOT VALID` (sin backfill, sin `VALIDATE`), `down` = `DROP CONSTRAINT`; up/down en `playnex_test` **después** de AC-R-22; insert sin ítem ⇒ falla; filas históricas `NULL` siguen legibles.
  - **AC:** AC-R-18(g).
- [ ] **T6.2 — Outbox de notificación (AC-R-10b/10c)**: `tests/pagos/refund-notification.test.ts` — cada transición (`requested/approved/done/rejected`) inserta **1** job en `jobs` en la misma TX con `dedup_key='refund:<id>:<status>'`; repetir no duplica (`uq_jobs_dedup`); el worker falso consume el job y llama a `TransactionalEmail` una vez; el payload no lleva el motivo interno ni token; fallo del `INSERT` del job revierte la transición.
  - **AC:** AC-R-10b, AC-R-10c.
- [ ] **T6.3 — Verify**: `npm run sdd:verify` verde sobre el árbol final; `npm run sdd:arch`.

**Commit U6** — pathspec: `db/migrations/0013_pagos_refund_item_not_null.sql`, `tests/pagos/refunds.test.ts`, `tests/pagos/refund-notification.test.ts`

## Dependencias que deben resolverse ANTES de aplicar

| # | Dependencia | Dueño | Consecuencia si falta |
|---|---|---|---|
| 1 | `0007_entrega_chat.sql` aplicada | Entrega-Chat | `guest_whatsapp` no existe (U2 degrada); su índice por conversación lo dropea `0011` (no se edita `0007`) |
| 2 | Reconciliar `specs/admin` (destino al aprobar, `approved` + "Marcar devuelto") | Admin ORD | Admin implementaría la semántica vieja y el contrato diverge |
| 2b | `OrderReleasePort` implementado por Antifraude (adapter) | Antifraude | U2 no puede cablear la compuerta (falla cerrado, no se saltea) |
| 3 | `specs/admin` con `## Paths en scope` | Admin ORD | Ningún commit de Admin pasa el gate |
| 4 | Códigos en `codes.ts` reclamados por una spec aprobada | Admin ORD / esta fase | Gate bloquea el commit de U5 |
| 5 | **Worker de outbox de `jobs` + plantilla de reembolso** (dueño Checkout; AC-R-10b) | Checkout | U6 no puede cablear el consumo: se declara bloqueado, no se inventa un segundo puerto ni envío directo |

## Decisiones cerradas por el DEV (2026-12-10)

- **DP-1 — `rejectHold` con solicitud activa del ítem ⇒ CERRADA**: reutiliza la fila activa en la misma TX con lock `orders → refunds` (`requested`⇒`done` + ledger del usuario; `approved`⇒`done` sin ledger; `done`⇒no-op), exenta del tope. **Se implementa** en T6.1b / AC-R-22.
- **DP-2 — `CHECK (order_item_id IS NOT NULL)` ⇒ CERRADA**: **no** va en `0011`; va en `0013` con `NOT VALID` (sin backfill ni `VALIDATE`) después de AC-R-22. **Se implementa** en T6.1c.
- **DP-3 — ajuste manual de saldo en Admin ⇒ CERRADA (fuera de alcance)**: no se agrega (`admin_adjustment` solo existe en el CHECK del ledger); el reembolso a billetera usa `refund_credit`. Cualquier caso real va a un ciclo propio. **No genera tarea.**

## Fuera de alcance (no se implementa acá)

- UI/route de Admin ORD (`/admin/pedidos/reembolsos`).
- Adapter HTTP del chat para `requestRefund`.
- Cualquier reembolso por pasarela.
- Reembolso de **unidades sueltas** dentro de una línea con `qty>1` (exclusión declarada del DEV: la línea se reembolsa completa, DEC-1).
- Cambiar la firma de `adminMarkRefundDone`, `rejectHold` o `createRefund` (`adminMarkRefundDone` amplía su transición por AC-R-06b; `rejectHold`/`createRefund` cambian su comportamiento por AC-R-22, misma firma).
- Segundo puerto de correo o plantillas fuera del `TransactionalEmail` existente.

---

📚 Referencias: `design.md`, `spec.md`, `explore.md`, `constitution-fases.md` (nivel 3), `database/SKILL.md`, `mutation-testing/SKILL.md`, `test-infra/SKILL.md`.
