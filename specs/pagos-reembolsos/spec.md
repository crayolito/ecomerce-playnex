# Spec — `pagos-reembolsos`

> Fase: **sdd-spec** · Fecha: 2026-12-08 · Feature **nueva** · **SOLO SPECS**.
> Explore: `explore.md` · Design: `design.md` · Tasks: `tasks.md` · Migración reservada: **`0011_pagos_reembolsos.sql`** (aditiva; **no aplicada**).
> Obedece `.cursor` completo. Lo que el repo diga gana sobre esta spec (`db/migrations/`, `src/features/payments`, `specs/{admin,entrega-chat,pagos}`).

## Paths en scope

- `src/features/payments/lib/refund-state.ts`
- `src/features/payments/lib/request-refund.ts`
- `src/features/payments/lib/approve-refund.ts`
- `src/features/payments/lib/reject-refund.ts`
- `db/migrations/0011_pagos_reembolsos.sql`
- `tests/pagos/refunds.test.ts`
- `tests/pagos/refund-state.test.ts`
- `tests/pagos/refund-request.test.ts`
- `tests/pagos/refund-approval.test.ts`

> `src/lib/errors/codes.ts` **no** se lista (archivo compartido): ver §Errores y design §7. Agregarlo acá mientras esta spec esté `PENDIENTE` bloquearía commits de otras fases que ya lo editan.

## Problema

El reembolso solicitado desde Entrega-Chat queda en `refunds.status='requested'` y **nadie lo resuelve**: no existe caso de uso que lo apruebe o rechace. `createRefund` no sirve para aprobar porque inserta una fila **nueva** `done` y acredita, dejando la solicitud original colgada (`src/features/payments/lib/refunds.ts:67-99`). Admin ORD ya define la decisión como suya y delega la ejecución a Pagos (`specs/admin/spec.md:163-167`).

## Objetivo

Exponer en Pagos los tres casos de uso del ciclo de vida del reembolso solicitado:

1. `requestRefund` — **crear** la solicitud (`requested`), destino y monto resueltos en servidor.
2. `approveRefundRequest` — **aprobar**: usuario registrado ⇒ acredita billetera BOB en la **misma TX**; invitado ⇒ solo marca `approved` (el `done` lo cierra `adminMarkRefundDone`).
3. `rejectRefundRequest` — **rechazar** con motivo.

Sin doble crédito, sin montos del cliente, sin saltarse el tope de lo pagado.

## Máquina de estados

```
                 approveRefundRequest            (wallet) same TX
  requested ─────────────────────────────▶ approved ─────────────▶ done
      │                                       │
      │                                       └──▶ done   (guest: adminMarkRefundDone + external_ref)
      └──────────── rejectRefundRequest ─────▶ rejected
```

| Desde | Acción | Hacia | Condición | Efecto |
|---|---|---|---|---|
| `requested` | `approveRefundRequest` (registrado, `destination='wallet'`) | `approved` → `done` (misma TX) | `orders.user_id IS NOT NULL` | `wallet_ledger` `refund_credit` + `wallets.balance` (trigger) |
| `requested` | `approveRefundRequest` (invitado, `destination='original_method'`) | `approved` | `orders.user_id IS NULL` | ninguno sobre `wallets` |
| `approved` | `adminMarkRefundDone` (existente) | `done` | `destination='original_method'` + `external_ref` | `external_ref` + `audit_log` |
| `requested` \| `approved` | `rejectRefundRequest` | `rejected` | `reason` 1..300 | `audit_log` `refund.reject` |
| `done` \| `rejected` | cualquiera de los tres | — | — | `REFUND_ALREADY_PROCESSED` (409) |

**Excepción declarada (no se toca):** `createRefund` sigue insertando `status='done'` directo para registrados cuando lo invoca Antifraude (`reject-hold.ts:99-104`). Es una decisión automática de fraude, no una solicitud: **no** pasa por `approved` y **no** se le aplica el tope (explore Q4, pendiente de OK).

## Alcance

**In scope:** `requestRefund`, `approveRefundRequest`, `rejectRefundRequest`, dominio puro de transición + tope (`refund-state.ts`), migración `0011` (estado `approved` + `approved_by`/`approved_at` + índice por conversación ampliado + índice de tope), tests nivel 3.

**Out of scope:** la UI de Admin ORD (dueño `specs/admin`), el adapter HTTP del chat (dueño `specs/entrega-chat`), `createRefund`/`adminMarkRefundDone` (se preservan tal cual), reembolso por pasarela (siempre manual/wallet), antifraude.

## Criterios de aceptación

### Contrato y creación

- **AC-R-01 (solicitud)** `requestRefund(db, input)` crea **una** fila `refunds` con `status='requested'`, `destination` resuelto en servidor (`user_id` ⇒ `wallet`, si no `original_method`, `refund-policy.ts:4-7`) y `amount_bob` calculado con `amountBobFromOrder` (`money.ts:82-89`). **No** escribe `wallet_ledger`, **no** toca `wallets`, **no** marca `done`. Devuelve `{kind:'requested', refundId}`.
- **AC-R-02 (idempotencia por conversación)** Si ya existe un refund de esa `conversation_id` en `requested|approved|done`, **devuelve ese `refundId`** sin insertar. Un `rejected` previo permite reintentar. Amplía el índice de `0007:53-56` a `IN ('requested','approved','done')`.
- **AC-R-03 (contacto del invitado)** `guestWhatsapp` opcional, solo si `requestedByUserId IS NULL`, validado E.164 (`^\+[1-9][0-9]{7,14}$`); si viene de un usuario registrado ⇒ `REFUND_REQUEST_INVALID` (422). Nunca se loguea ni se devuelve. Si `0007` no está aplicada (columna ausente), **no se persiste** y se registra la degradación.
- **AC-R-04 (monto del cliente prohibido)** `requestRefund` **no** acepta `amount`, `amountBob`, `destination` ni `status` en su input; si el llamador los manda, se **ignoran** (allowlist de campos). Monto y destino siempre del servidor.

### Aprobación

- **AC-R-05 (aprobar registrado ⇒ billetera BOB, misma TX)** `approveRefundRequest` con `destination='wallet'`: en **una** transacción, `requested → approved` (`approved_by`, `approved_at`) y `approved → done` (`processed_by`, `processed_at`), `INSERT wallet_ledger` `refund_credit` con `amount = refunds.amount_bob`, `refund_id`, `order_id`, `payment_id`, `idempotency_key='refund:<refundId>'`, `audit_log` `refund.approve`. El saldo lo aplica el trigger `wallet_apply_entry` (`0001:632-641`); **la app nunca escribe `wallets.balance`**.
- **AC-R-06 (aprobar invitado ⇒ `approved`, sin ledger)** `destination='original_method'`: solo `requested → approved`. **Cero** filas en `wallet_ledger`, **cero** cambios en `wallets`. El paso a `done` ocurre por `adminMarkRefundDone` con `external_ref` (existente, `refunds.ts:118-169`). Aprobar un invitado **no** exige `external_ref`.
- **AC-R-07 (destino incompatible)** Si `destination='wallet'` pero `orders.user_id IS NULL`, o `destination='original_method'` pero `orders.user_id IS NOT NULL` ⇒ `REFUND_ACTION_NOT_ALLOWED` (409). Nunca se "corrige" el destino en la aprobación.
- **AC-R-08 (nunca más que lo pagado)** Antes de insertar la solicitud y antes de aprobar, se verifica con lock de `orders` que `SUM(amount_bob)` de los refunds en `requested|approved|done` del pedido **no supere** `payments.amount_bob` del último pago `confirmed`. Excedido ⇒ `REFUND_EXCEEDS_PAID` (409). El monto **no** se recalcula en la aprobación: se usa el `amount_bob` ya congelado en la fila.
- **AC-R-09 (ítem ya `delivered`)** Un ítem `delivered` **no** bloquea la solicitud ni la aprobación: la decisión es **solo del admin** (`specs/entrega-chat/spec.md:169`). El chat no decide ni promete plazo.

### Rechazo

- **AC-R-10 (rechazar con motivo)** `rejectRefundRequest(db, {refundId, actorUserId, reason, ip})` con `reason` `trim` 1..300; vacío ⇒ `REFUND_REJECT_REASON_REQUIRED` (422). `requested|approved → rejected` con `processed_by`/`processed_at`; **no** hay columna nueva de motivo: vive en `audit_log` `refund.reject` `{reason}` (`specs/admin/spec.md:165`).
- **AC-R-11 (rechazo libera el tope)** Un `rejected` deja de contar en el `SUM` de AC-R-08 (permite reintentar).

### Concurrencia, idempotencia y errores

- **AC-R-12 (lock y no doble crédito)** Orden de locks **fijo `orders` → `refunds`** (igual que `createRefund:42`), para no deadlockear con `rejectHold`. Dos aprobaciones concurrentes ⇒ **una** fila en `wallet_ledger` (garantía de `uq_ledger_one_credit_per_refund`, `0001:626-627`) y la segunda recibe `REFUND_ALREADY_PROCESSED` (409). El `UPDATE` final lleva `WHERE status='requested'`; 0 filas ⇒ 409.
- **AC-R-13 (idempotencia exacta)** Un segundo `approve` sobre un refund ya `done` **no re-ejecuta** el crédito y devuelve 409. Un segundo `reject` sobre `rejected` ⇒ 409. El retry nunca produce un segundo asiento.
- **AC-R-14 (no encontrado)** `refundId` inexistente ⇒ `REFUND_NOT_FOUND` (404, sin filtrar existencia).
- **AC-R-15 (recovery de fallo parcial)** Si el `INSERT wallet_ledger` o el `audit_log` falla, la TX revierte **todo**: el refund queda `requested` (o `approved` previo) y el saldo **no** cambia. Test: forzar fallo entre update y ledger ⇒ `refunds.status` y `wallets.balance` intactos.
- **AC-R-16 (auditoría)** Cada decisión escribe `audit_log` con `actor_type='user'`, `actor_user_id`, `action` (`refund.approve`/`refund.reject`), `entity_type='refund'`, `entity_id`, `before`/`after`, `ip`. **Sin** email, sin contenido, sin `guest_whatsapp`, sin montos del cliente.
- **AC-R-17 (errores)** Códigos y status: `REFUND_NOT_FOUND` 404 · `REFUND_ALREADY_PROCESSED` 409 · `REFUND_ACTION_NOT_ALLOWED` 409 · `REFUND_REJECT_REASON_REQUIRED` 422 · `REFUND_EXCEEDS_PAID` 409 (nuevo, propio de esta fase) · `REFUND_REQUEST_INVALID` 422 (existente, `codes.ts:65`) · `VALIDATION_FAILED` 422. RFC 9457 con `code` + `correlationId` (`error-contract`).
- **AC-R-18 (migración)** `0011_pagos_reembolsos.sql` es **aditiva y reversible**: (a) relaja `ck` de `refunds.status` para incluir `'approved'` (DROP+ADD constraint, sin tocar filas); (b) agrega `approved_by uuid REFERENCES users(id)`, `approved_at timestamptz`; (c) `CHECK (status <> 'approved' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL))`; (d) redefine el índice parcial por conversación incluyendo `approved`; (e) agrega índice de tope `(order_id) WHERE status IN ('requested','approved','done')`. **Sin** `DROP COLUMN` de negocio. `down` documentado (pierde `approved_*`, no historial financiero).

### Invariantes y regresión

- **AC-R-19 (invariante de dinero)** `wallets.balance = SUM(wallet_ledger.amount)` por usuario, y `balance >= 0` siempre. Property-based sobre el dominio puro (saldo no negativo, `f(f(x))=f(x)` para la transición terminal).
- **AC-R-20 (regresión)** `createRefund` y `adminMarkRefundDone` **no cambian de firma ni de comportamiento**: `tests/pagos/refunds.test.ts` sigue verde sin edits de asserts. `rejectHold` sigue verde.

## Testing (nivel 3 — dinero, fuente única `constitution-fases.md`)

Escala: **nivel 3** (camino crítico). Obligatorio, ejecutado, no opt-out.

**Segundo eje — señal presente ⇒ test obligatorio:**

| Señal | Test exigido | AC |
|---|---|---|
| **Concurrencia** (misma fila de `refunds`, mismo `order`) | 2 aprobaciones en paralelo sobre BD real (no mock) ⇒ 1 asiento de ledger, 1×200/1×409; `SUM(wallet_ledger)=amount` | AC-R-12, AC-R-13 |
| **Invariante de dinero** | property-based: `balance = SUM(ledger)`, `balance >= 0`, transición terminal idempotente | AC-R-19 |
| **Cruza un contrato** (`PaymentRefundPort` Entrega-Chat ↔ Pagos; Admin ORD ↔ Pagos) | contract test contra el **mismo** artefacto de contrato (firmas de `requestRefund`/`approve`/`reject`), no dos mocks | AC-R-01, AC-R-05, AC-R-06 |
| **Depende del tiempo** | no aplica (sin TTL/ventana en esta unidad) — **se declara**, no se asume | — |
| **Recovery de fallo parcial** | fallo entre `UPDATE refunds` y `INSERT ledger` ⇒ rollback total | AC-R-15 |

**Mutation:** Stryker **solo** sobre `src/features/payments/lib/refund-state.ts` (módulo puro: transición de estados + tope). Mutar `approve-refund.ts` (I/O) queda fuera por bajo valor. Config: reusar `stryker.pagos.config.json` o un `stryker.reembolsos.config.json` acotado. Mutante vivo en la guarda de tope o en la transición = hallazgo de verify.

**Tests de seguridad:** `approve`/`reject` sin sesión ⇒ 401, rol no admin ⇒ 403 (BFLA); `refundId` de otro pedido ⇒ 404 sin filtrar (IDOR/BOLA); campo extra (`amount`) en input ⇒ ignorado (mass assignment, `constitution-fases.md:60`).

## Decisiones abiertas (negocio — requieren OK del dev)

- **Q1 — monto de un refund por ítem.** Propuesta: `order_item_id` presente ⇒ `amount_bob` = `line_total` del ítem (BOB con fx congelado); ausente ⇒ total del pedido. *Sin OK, se implementa la propuesta y se declara.*
- **Q2 — múltiples reembolsos activos por pedido.** Propuesta: permitidos mientras `SUM ≤ pagado` (AC-R-08). *Alternativa: uno solo por pedido.*
- **Q3 — visibilidad de `approved`.** Propuesta: interno de Admin; el DTO de cliente colapsa `approved` → `requested`.
- **Q4 — `rejectHold` y el tope.** Propuesta: exento (AC-R-08 no aplica a la decisión automática de fraude) y documentado.

## Dependencias

| Dependencia | Estado | Bloquea |
|---|---|---|
| `0007_entrega_chat.sql` (`guest_whatsapp`, índice por conversación) | **untracked** al escribir esta spec | AC-R-02, AC-R-03 (degradan, no rompen) |
| Admin ORD (`AC-ORD-8..12`) | **reconciliar AC-ORD-9** (hoy marca `done` al aprobar invitado; esta spec usa `approved`) | apply de la cola admin |
| Códigos `REFUND_NOT_FOUND`/`REFUND_ALREADY_PROCESSED`/`REFUND_ACTION_NOT_ALLOWED`/`REFUND_REJECT_REASON_REQUIRED` | **no existen** en `codes.ts`; esta spec fija el contrato | apply (edit compartido, ver design §7) |
| `refunds` con estado `approved` | **no existe** en `0001:574` | todo (necesita `0011`) |

## Deuda declarada (no se corrige acá)

- **D1** `adminMarkRefundDone` usa `ORDER_NOT_FOUND` para un refund ausente y devuelve 200 cuando ya está `done` (`refunds.ts:138,140-142`), contra `REFUND_NOT_FOUND`/`REFUND_ALREADY_PROCESSED` de Admin ORD. No se toca: tiene tests verdes y es de otra unidad; se alinea cuando Admin ORD implemente su action.
- **D2** `0007` no está commiteada: la columna `guest_whatsapp` y el índice por conversación pueden no existir al aplicar. Se degrada declarado.
- **D3** No hay constraint de un solo pago confirmado por pedido: el tope (AC-R-08) asume «el último confirmado» (`reject-hold.ts:115-124`).

---

📚 Referencias: `explore.md`, `specs/admin/spec.md`, `specs/entrega-chat/spec.md`, `specs/pagos/{spec,design}.md`, `db/migrations/0001_baseline.sql`, `db/migrations/0004_checkout.sql`, `db/migrations/0007_entrega_chat.sql`, `database/SKILL.md`, `error-contract/SKILL.md`, `mutation-testing/SKILL.md`, `test-infra/SKILL.md`, `constitution-fases.md` (nivel 3), `patterns-by-layer.mdc`.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Aprobado por dev: 2026-12-08 sha256:41ed1f1369bd
