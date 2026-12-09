# Spec — `pagos-reembolsos`

> Fase: **sdd-spec** · Fecha: 2026-12-08 · Feature **nueva** · **SOLO SPECS**.
> Explore: `explore.md` · Design: `design.md` · Tasks: `tasks.md` · Migración reservada: **`0011_pagos_reembolsos.sql`** (aditiva; **no aplicada**).
> Obedece `.cursor` completo. Lo que el repo diga gana sobre esta spec (`db/migrations/`, `src/features/payments`, `specs/{admin,entrega-chat,pagos}`).

> **Enmienda «reembolso por ítem» (2026-12-09) — vinculante (decisión DEV, no se discute).** (1) El reembolso es **por ítem** (fila de `order_items`, línea completa; **no** se reembolsan unidades sueltas de una línea con `qty>1` — exclusión declarada, no deuda). Una solicitud apunta a **exactamente un ítem** (`refunds.order_item_id` ya existe en el baseline, `0001_baseline.sql:571` — **columna**, no tabla hija). (2) **Una solicitud activa** (`requested|approved`) **por ítem**; un pedido puede tener varias activas si son de ítems distintos y puede volver a pedir cuando la del ítem se resuelva. (3) Tope **por ítem**: monto reembolsable de la línea = prorrateo de `payments.amount_bob` ponderando `line_total` (descuento prorrateado; el resto del redondeo va a la **última** línea ⇒ Σ líneas = pagado); función pura + mutation. (4) `rejectHold` reembolsa **todos** los ítems no reembolsados del pedido vía `createRefund`, **exento** del tope por solicitud. (5) Contacto del invitado = **email del pedido** (obligatorio, `ck_order_buyer` `0001:299-301`) + WhatsApp opcional (ya decidido). (6) Los cambios de estado del reembolso **notifican** por el puerto `TransactionalEmail` existente, post-commit; el usuario ve el estado en texto simple **sin** el motivo interno de rechazo. (7) `orders.status` **no** cambia (su enum no soporta `refunded`, `0001:286-287`) — declarado. El sello previo `sha256:41ed1f1369bd` quedó invalidado por esta enmienda; **re-sellado 2026-12-09** (autorización explícita del DEV a este agente; hash vigente en la línea final del archivo).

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

**Excepción declarada (no se toca):** `createRefund` sigue insertando `status='done'` directo para registrados cuando lo invoca Antifraude (`reject-hold.ts:99-104`). Es una decisión automática de fraude, no una solicitud: **no** pasa por `approved` y está **exento** del tope por solicitud (DECISIÓN DEV 4 de la enmienda; ver AC-R-22). Con la enmienda por ítem, `createRefund` reembolsa **todos los ítems no reembolsados** del pedido (uno por fila `done`, `order_item_id` de cada línea) en vez de una fila por el total.

## Alcance

**In scope:** `requestRefund`, `approveRefundRequest`, `rejectRefundRequest`, dominio puro de transición + tope **por ítem** (`refund-state.ts`) + **prorrateo puro** (`refund-proration.ts`), migración `0011` (estado `approved` + `approved_by`/`approved_at` + índice único **una activa por ítem** + índice de tope por ítem), tests nivel 3.

**Out of scope:** la UI de Admin ORD (dueño `specs/admin`), el adapter HTTP del chat (dueño `specs/entrega-chat`), `createRefund`/`adminMarkRefundDone` (se preservan tal cual), reembolso por pasarela (siempre manual/wallet), antifraude.

## Criterios de aceptación

### Contrato y creación

- **AC-R-01 (solicitud por ítem)** `requestRefund(db, input)` crea **una** fila `refunds` con `status='requested'`, `order_item_id` **obligatorio** y perteneciente al pedido (`REFUND_ITEM_NOT_IN_ORDER` 404 si no) y `destination` resuelto en servidor (`user_id` ⇒ `wallet`, si no `original_method`, `refund-policy.ts:4-7`). `amount_bob` = **monto reembolsable de la línea** (prorrateo puro §Prorrateo, `refund-proration.ts`): `line_total` del ítem convertido a BOB con `orders.fx_rate_to_bob` congelado (`round_half_up` 14,2), menos el descuento prorrateado por `line_total`, con el resto del redondeo en la **última** línea ⇒ Σ montos por línea = `payments.amount_bob`. Menos lo ya activo (`requested|approved|done`) de ese ítem ⇒ `REFUND_EXCEEDS_ITEM_PAID` (409) si no queda saldo reembolsable en la línea. **No** escribe `wallet_ledger`, **no** toca `wallets`, **no** marca `done`. Devuelve `{kind:'requested', refundId}`.
- **AC-R-02 (idempotencia por conversación)** Si ya existe un refund de esa `conversation_id` en `requested|approved|done`, **devuelve ese `refundId`** sin insertar. Un `rejected` previo permite reintentar. Amplía el índice de `0007:58-60` a `IN ('requested','approved','done')`.
- **AC-R-03 (contacto del invitado)** Contacto = **email del pedido** (`orders.guest_email`, obligatorio por `ck_order_buyer`, `0001:299-301`): si el pedido no lo tiene (no puede ocurrir con el CHECK vigente) ⇒ `REFUND_REQUEST_INVALID` (422). `guestWhatsapp` opcional, solo si `requestedByUserId IS NULL`, validado E.164 (`^\+[1-9][0-9]{7,14}$`); si viene de un usuario registrado ⇒ `REFUND_REQUEST_INVALID` (422). Nunca se loguea ni se devuelve. Si `0007` no está aplicada (columna ausente), **no se persiste** y se registra la degradación.
- **AC-R-04 (monto del cliente prohibido)** `requestRefund` **no** acepta `amount`, `amountBob`, `destination` ni `status` en su input; si el llamador los manda, se **ignoran** (allowlist de campos). Monto y destino siempre del servidor.
- **AC-R-04b (una activa por ítem)** Ya existe refund **activo** (`requested|approved`) del mismo `order_item_id` ⇒ `REFUND_ITEM_ALREADY_ACTIVE` (409). Red de concurrencia: índice único parcial `uq_refunds_one_active_per_item` (`0011`, §AC-R-18); violación en carrera ⇒ re-leer y devolver el activo existente. Un pedido puede tener varias activas simultáneas si son de **ítems distintos** (DECISIÓN DEV 2).

### Aprobación

- **AC-R-05 (aprobar registrado ⇒ billetera BOB, misma TX)** `approveRefundRequest` con `destination='wallet'`: en **una** transacción, `requested → approved` (`approved_by`, `approved_at`) y `approved → done` (`processed_by`, `processed_at`), `INSERT wallet_ledger` `refund_credit` con `amount = refunds.amount_bob`, `refund_id`, `order_id`, `payment_id`, `idempotency_key='refund:<refundId>'`, `audit_log` `refund.approve`. El saldo lo aplica el trigger `wallet_apply_entry` (`0001:632-641`); **la app nunca escribe `wallets.balance`**.
- **AC-R-06 (aprobar invitado ⇒ `approved`, sin ledger)** `destination='original_method'`: solo `requested → approved`. **Cero** filas en `wallet_ledger`, **cero** cambios en `wallets`. El paso a `done` ocurre por `adminMarkRefundDone` con `external_ref` (existente, `refunds.ts:118-169`). Aprobar un invitado **no** exige `external_ref`.
- **AC-R-07 (destino incompatible)** Si `destination='wallet'` pero `orders.user_id IS NULL`, o `destination='original_method'` pero `orders.user_id IS NOT NULL` ⇒ `REFUND_ACTION_NOT_ALLOWED` (409). Nunca se "corrige" el destino en la aprobación.
- **AC-R-08 (tope por ítem — nunca más que lo pagado)** El monto reembolsable de cada línea ya nace capado por el prorrateo (AC-R-01): la suma de los montos por línea **siempre** es igual a `payments.amount_bob` del **único** pago `confirmed` (`uq_payments_one_confirmed`, `0001:429`; la vieja deuda D3 queda cerrada por el esquema). Antes de insertar la solicitud y antes de aprobar, se verifica con lock de `orders` que `SUM(amount_bob)` de los refunds **activos** (`requested|approved|done`) de **ese ítem** no supere el **monto reembolsable de la línea** (prorrateo, `refund-proration.ts`). Excedido ⇒ `REFUND_EXCEEDS_ITEM_PAID` (409). El monto **no** se recalcula en la aprobación: se usa el `amount_bob` ya congelado en la fila.
- **AC-R-09 (ítem ya `delivered`)** Un ítem `delivered` **no** bloquea la solicitud ni la aprobación: la decisión es **solo del admin** (`specs/entrega-chat/spec.md:169`). El chat no decide ni promete plazo.

### Rechazo

- **AC-R-10 (rechazar con motivo)** `rejectRefundRequest(db, {refundId, actorUserId, reason, ip})` con `reason` `trim` 1..300; vacío ⇒ `REFUND_REJECT_REASON_REQUIRED` (422). `requested|approved → rejected` con `processed_by`/`processed_at`; **no** hay columna nueva de motivo: vive en `audit_log` `refund.reject` `{reason}` (`specs/admin/spec.md:165`). El `reason` del cliente (nota ≤ 280) ya vive en `refunds.reason` (`0001:579`).
- **AC-R-10b (notificación por correo)** Cada cambio de estado del reembolso (`requested` creado, `approved`, `done`, `rejected`) dispara **post-commit** un envío por el puerto **`TransactionalEmail`** existente (dueño Checkout, `specs/checkout/design.md:20-39`); **nunca** dentro de la TX (regla vigente). El correo al usuario muestra el estado **en texto simple** y **nunca** incluye el motivo interno de rechazo (queda en `audit_log`, solo Admin), montos del cliente ni datos internos. Destinatario: `users.email` (registrado) u `orders.guest_email` (invitado). Plantillas nuevas en la unión del puerto (por ejemplo `pagos.refund_state`), alineadas a la firma vigente; el envío falla blando (`{ok:false}`) sin bloquear la decisión.
- **AC-R-10c (visibilidad de estados)** El DTO de cliente expone el estado del reembolso del ítem en texto simple (`solicitado / aprobado / completado / rechazado`), **sin** el motivo interno de rechazo ni montos del cliente; el motivo vive solo en `audit_log` (Admin).
- **AC-R-11 (rechazo libera el tope)** Un `rejected` deja de contar en el `SUM` de AC-R-08 (permite reintentar).

### Concurrencia, idempotencia y errores

- **AC-R-12 (lock y no doble crédito)** Orden de locks **fijo `orders` → `refunds`** (igual que `createRefund:42`), para no deadlockear con `rejectHold`. Dos aprobaciones concurrentes ⇒ **una** fila en `wallet_ledger` (garantía de `uq_ledger_one_credit_per_refund`, `0001:626-627`) y la segunda recibe `REFUND_ALREADY_PROCESSED` (409). El `UPDATE` final lleva `WHERE status='requested'`; 0 filas ⇒ 409.
- **AC-R-13 (idempotencia exacta)** Un segundo `approve` sobre un refund ya `done` **no re-ejecuta** el crédito y devuelve 409. Un segundo `reject` sobre `rejected` ⇒ 409. El retry nunca produce un segundo asiento.
- **AC-R-14 (no encontrado)** `refundId` inexistente ⇒ `REFUND_NOT_FOUND` (404, sin filtrar existencia).
- **AC-R-15 (recovery de fallo parcial)** Si el `INSERT wallet_ledger` o el `audit_log` falla, la TX revierte **todo**: el refund queda `requested` (o `approved` previo) y el saldo **no** cambia. Test: forzar fallo entre update y ledger ⇒ `refunds.status` y `wallets.balance` intactos.
- **AC-R-16 (auditoría)** Cada decisión escribe `audit_log` con `actor_type='user'`, `actor_user_id`, `action` (`refund.approve`/`refund.reject`), `entity_type='refund'`, `entity_id`, `before`/`after`, `ip`. **Sin** email, sin contenido, sin `guest_whatsapp`, sin montos del cliente.
- **AC-R-17 (errores)** Códigos y status: `REFUND_NOT_FOUND` 404 · `REFUND_ALREADY_PROCESSED` 409 · `REFUND_ACTION_NOT_ALLOWED` 409 · `REFUND_REJECT_REASON_REQUIRED` 422 · `REFUND_ITEM_NOT_IN_ORDER` 404 (nuevo: el ítem no pertenece al pedido) · `REFUND_ITEM_ALREADY_ACTIVE` 409 (nuevo: ya hay solicitud activa del ítem) · `REFUND_EXCEEDS_ITEM_PAID` 409 (nuevo: sin saldo reembolsable en la línea) · `REFUND_REQUEST_INVALID` 422 (existente, `codes.ts:65`) · `REFUND_STATE_UNSUPPORTED` 422 · `VALIDATION_FAILED` 422. RFC 9457 con `code` + `correlationId` (`error-contract`). `REFUND_EXCEEDS_PAID` (global) **se elimina del alcance**: ningún path lo emite tras la enmienda.
- **AC-R-18 (migración)** `0011_pagos_reembolsos.sql` es **aditiva y reversible**: (a) relaja `ck` de `refunds.status` para incluir `'approved'` (DROP+ADD constraint, sin tocar filas); (b) agrega `approved_by uuid REFERENCES users(id)`, `approved_at timestamptz`; (c) `CHECK (status <> 'approved' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL))`; (d) agrega el índice único parcial **`uq_refunds_one_active_per_item`** `ON refunds(order_item_id) WHERE order_item_id IS NOT NULL AND status IN ('requested','approved')` (una activa por ítem, AC-R-04b); (e) agrega índice de tope `(order_item_id) WHERE status IN ('requested','approved','done')` (SUM por ítem, AC-R-08). **No** redefine el índice por conversación de `0007:58-60` en esta enmienda (queda tal cual; el patrón de dos activas por conversación que introduce AC-R-04b se reconcilia en la unidad que lo necesite, declarado en design §2). **Sin** `DROP COLUMN` de negocio. `down` documentado (pierde `approved_*`, no historial financiero).

### Invariantes y regresión

- **AC-R-19 (invariante de dinero)** `wallets.balance = SUM(wallet_ledger.amount)` por usuario, y `balance >= 0` siempre. Property-based sobre el dominio puro (saldo no negativo, `f(f(x))=f(x)` para la transición terminal).
- **AC-R-20 (regresión y firma)** `createRefund` y `adminMarkRefundDone` **no cambian de firma** ni su contrato de destino (wallet/`original_method`) ni su invariante financiero (Σ `amount_bob` reembolsado ≤ pagado). El **comportamiento interno** de `createRefund` cambia por AC-R-22 (filas por ítem en vez de una fila global): los asserts existentes de `tests/pagos/refunds.test.ts` que fijan **una fila por pedido** y el **monto global** se actualizan a **Σ filas por ítem = mismo monto** — cambio declarado aquí con su porqué (enmienda por ítem del DEV), **no** se relaja ninguna guarda financiera: el invariante Σ reembolsado = pagado (exento) y sin doble crédito se conservan y se testan. `rejectHold` sigue verde con sus asserts de resultado (`refundId`, `destination`).
- **AC-R-21 (prorrateo puro)** `refund-proration.ts` (nuevo, **puro**, sin `pg`): `refundableBobByLine({lines: [{itemId, lineTotal}], paidBob, fxRateToBob, currency})` → mapa `itemId → monto reembolsable en BOB`. Algoritmo: cada línea aporta `round_half_up(line_total / Σ line_total × paidBob, 14,2)` en BOB (descuento del pedido prorrateado por `line_total`; cada línea ya convierte su `unit_price × qty` con `fx_rate_to_bob` congelado); el **resto del redondeo** se asigna a la **última** línea para que `Σ mapa = paidBob` **exacto** (comparación por string con `compareDecimals`, `money.ts:44-53`; aritmética con `BigInt` en centavos, nunca `Number`). Entrada `Σ line_total = 0` ⇒ error de dominio tipado (pedido sin líneas no reembolsa). Invariante testado: Σ = pagado para cualquier combinación (property-based) y mutation **obligatorio** sobre este archivo.
- **AC-R-22 (rejectHold — reembolso total por ítems, exento del tope)** Cuando Antifraude rechaza un hold (`reject-hold.ts:99-104`), `createRefund` reembolsa **todos los ítems no reembolsados** del pedido: por cada `order_items` del pedido **sin** refund activo (`requested|approved|done`) inserta **una** fila `refunds(status='done')` con su `order_item_id` y el monto reembolsable de la línea (AC-R-01); invitado ⇒ `destination='original_method'` sin ledger. Esta decisión automática de fraude está **exenta** del tope por solicitud (DECISIÓN DEV 4) y **no** pasa por `approved`. Firma de `createRefund(db, {orderId, paymentId, requestedBy})` **sin cambios** (AC-R-20). Un ítem con refund activo previo **no** se vuelve a reembolsar (el hold cancela el pedido; el refund previo ya fijó su monto).
- **AC-R-23 (estado del pedido)** `orders.status` **no** cambia por un reembolso (o varios): su enum (`0001:286-287`) **no soporta** `refunded` y esta enmienda no agrega estados al pedido. Un pedido con todas sus líneas reembolsadas queda con su estado vigente (`paid|cancelled`) y la trazabilidad financiera vive en `refunds`/`wallet_ledger`; la cola de Admin ve el detalle por ítem. **Declarado** como límite del esquema, no como deuda.

## Testing (nivel 3 — dinero, fuente única `constitution-fases.md`)

Escala: **nivel 3** (camino crítico). Obligatorio, ejecutado, no opt-out.

**Segundo eje — señal presente ⇒ test obligatorio:**

| Señal | Test exigido | AC |
|---|---|---|
| **Concurrencia** (misma fila de `refunds`, mismo `order`, **mismo ítem**) | 2 solicitudes paralelas del **mismo ítem** ⇒ 1 fila + 409 (índice único por ítem); 2 solicitudes paralelas de **ítems distintos** ⇒ 2 filas (permitido, DEC-2); 2 aprobaciones en paralelo sobre BD real (no mock) ⇒ 1 asiento de ledger, 1×200/1×409; `SUM(wallet_ledger)=amount` | AC-R-04b, AC-R-12, AC-R-13 |
| **Invariante de dinero** | property-based: prorrateo con `Σ por línea = paidBob` **exacto** (resto a la última línea), `balance = SUM(ledger)`, `balance >= 0`, transición terminal idempotente | AC-R-21, AC-R-19 |
| **Cruza un contrato** (`PaymentRefundPort` Entrega-Chat ↔ Pagos; Admin ORD ↔ Pagos; `TransactionalEmail` Checkout ↔ Pagos) | contract test contra el **mismo** artefacto de contrato (firmas de `requestRefund`/`approve`/`reject` + plantilla de correo), no dos mocks | AC-R-01, AC-R-05, AC-R-06, AC-R-10b |
| **Depende del tiempo** | no aplica (sin TTL/ventana en esta unidad) — **se declara**, no se asume | — |
| **Recovery de fallo parcial** | fallo entre `UPDATE refunds` y `INSERT ledger` ⇒ rollback total; el correo de estado se envía post-commit y un fallo de envío **no** revierte la decisión (AC-R-10b) | AC-R-15 |

**Mutation:** Stryker **solo** sobre módulos puros: `src/features/payments/lib/refund-state.ts` (transición + tope por ítem) y `src/features/payments/lib/refund-proration.ts` (prorrateo: mutante vivo en el redondeo o en el resto a la última línea = hallazgo). Mutar `approve-refund.ts` (I/O) queda fuera por bajo valor. Config: reusar `stryker.pagos.config.json` o un `stryker.reembolsos.config.json` acotado.

**Tests de seguridad:** `approve`/`reject` sin sesión ⇒ 401, rol no admin ⇒ 403 (BFLA); `refundId` de otro pedido ⇒ 404 sin filtrar (IDOR/BOLA); `orderItemId` de otro pedido ⇒ `REFUND_ITEM_NOT_IN_ORDER` 404 sin filtrar (IDOR); campo extra (`amount`) en input ⇒ ignorado (mass assignment, `constitution-fases.md:60`); el motivo interno de rechazo nunca sale por correo ni DTO de cliente (AC-R-10c).

## Decisiones cerradas (enmienda por ítem — DECISIÓN DEV 2026-12-09, resuelven las Q abiertas)

- **DEC-1 (Q1 — monto por ítem):** el reembolso es **por línea completa** de `order_items` (no unidades sueltas de una línea con `qty>1` — **exclusión declarada**, no deuda). Monto = prorrateo puro (AC-R-01/AC-R-21): `line_total` → BOB con fx congelado, descuento prorrateado por `line_total`, resto de redondeo a la **última** línea, Σ líneas = `payments.amount_bob` (único confirmado, `uq_payments_one_confirmed` `0001:429`).
- **DEC-2 (Q2 — múltiples activos):** **una solicitud activa (`requested|approved`) por ítem** (`uq_refunds_one_active_per_item`, AC-R-04b); un pedido puede tener varias activas de ítems distintos y re-solicitar cuando la del ítem se resuelva.
- **DEC-3 (Q3 — visibilidad de `approved`):** el usuario ve el estado en **texto simple** por el correo y la vista (`aprobado` sin detalles internos); el motivo interno de rechazo queda **solo** en `audit_log` (Admin). AC-R-10c.
- **DEC-4 (Q4 — `rejectHold` y el tope):** la decisión automática de fraude está **exenta** del tope por solicitud y reembolsa **todos los ítems no reembolsados** vía `createRefund` (AC-R-22). Documentado como excepción.
- **DEC-5 (contacto del invitado):** email del pedido **obligatorio** (front y `createOrder`; ya garantizado por `ck_order_buyer` `0001:299-301`) + WhatsApp opcional (ya decidido en enmienda 2 de entrega-chat). El correo del pedido lleva el link `/pedido/[token]` (creación) y la recuperación por `/pedido/recuperar` cubre el caso de pago fallido; los correos de cambio de estado de reembolso **no** incluyen token (el hash no es reversible, `0001:285`) — redirigen a `/pedido/recuperar`.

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
- **~~D3~~ (cerrada):** la antigua deuda "no hay constraint de un solo pago confirmado" quedó resuelta por el esquema real: `uq_payments_one_confirmed` (`0001_baseline.sql:429`) garantiza **un único** pago `confirmed` por pedido — el tope por ítem (AC-R-08) se apoya en ese invariante.

---

📚 Referencias: `explore.md`, `specs/admin/spec.md`, `specs/entrega-chat/spec.md`, `specs/pagos/{spec,design}.md`, `db/migrations/0001_baseline.sql`, `db/migrations/0004_checkout.sql`, `db/migrations/0007_entrega_chat.sql`, `database/SKILL.md`, `error-contract/SKILL.md`, `mutation-testing/SKILL.md`, `test-infra/SKILL.md`, `constitution-fases.md` (nivel 3), `patterns-by-layer.mdc`.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Aprobado por dev: 2026-12-09 sha256:e9d7eec277af
