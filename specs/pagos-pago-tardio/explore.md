# Explore — Pagos: pago tardío (confirmación sobre pedido no pagable)

> Feature: `pagos-pago-tardio` · Fecha: 2026-12-14
> Base: `origin/main` (`51db9b5`) · Worktree: `../playnex-spec-tardio` · Rama: `spec/pagos-pago-tardio`
> Solo lectura del código de la app; única escritura de este ciclo: `specs/pagos-pago-tardio/**`.
> Origen: auditoría R5 de `specs/checkout-reanudar` (deuda bloqueante `D-LATE-PAYMENT`).

## Propiedades del cambio

| Propiedad | Valor |
|---|---|
| Tamaño | **Grande**: contrato de confirmación + máquina de estados + migración + admin + tests de concurrencia. |
| Riesgo | **ALTO** — camino crítico de dinero (nivel 3). Un error deja cobros confirmados sin pedido pagable o duplica entrega/stock. |
| Área sensible | Pagos, Pedidos (expiración/stock), Admin, migración de esquema. Dispara SDD completo y sesión fresca. |
| Tipo de cambio | Cambio de contrato interno/observable: `confirmPayment` ahora distingue confirmación normal de tardía; `applyBinanceQueryToPayment`, `adminConfirmQrBobPayment`, `ConfirmQrPaymentDTO` y la cola admin cambian; migración aditiva `NNNN_pagos_pago_tardio.sql`. |
| Datos destructivos | **Ninguno.** Migración aditiva; el `down` aborta si existen pagos tardíos, casos o correlaciones en `audit_log` (no borra evidencia). No se toca `stock_units`, `payments` existentes ni `orders` de forma destructiva. |
| Seguridad situacional | Admin resolve exige rol admin en servidor, rate limit por actor + techo global, schema estricto (`strictObject`), allowlist de campos, auditoría con correlación; confirmaciones de proveedor ya tienen firma/consulta oficial. |
| Segundo eje de testing | **Concurrencia** (confirm vs `expireOrder`, dos confirmaciones/replay, webhook vs poll) sobre PostgreSQL real; **tiempo** con reloj inyectable (`clock`) sin `Date.now()` en la lógica; **invariante de dinero/estado** con property-based determinista; **contrato** de DTO/result types compartidos. |
| Recovery de fallo parcial | Transacción única: pago + caso tardío + `orders.needs_attention` + `audit_log`; rollback completo ante fallo intermedio. Resolución admin: transición del caso + auditorías en la misma TX; replay/conflicto sin segundo efecto. |
| Deuda bloqueante que cierra | `D-LATE-PAYMENT` de `specs/checkout-reanudar`: hoy un pago confirmado sobre pedido expirado/cancelado/no pagable se pierde en silencio. |

## Memoria previa consultada

- `mem_search` del proyecto `playnexstore` (2026-12-14): búsqueda `pago tardío confirmPayment expires_at ORDER_NOT_PAYABLE` → 1 memoria: **#1756 "Spec checkout-reanudar sellado (explore+spec)"**. Se consultó con `mem_get_observation(1756)`: confirma que R5 registró el hueco de pago tardío como deuda **BLOQUEANTE** `D-LATE-PAYMENT`, sin implementarlo, y que `confirmPayment` no compara `expires_at`; tras `expireOrder` lanza `ORDER_NOT_PAYABLE` y deja el pago abierto sin conciliación ni auditoría. También registra `reservation_ttl_minutes` default efectivo 20 (migración 0019) y que no se editan specs sellados.
- Búsqueda `checkout-reanudar R5 pago tardío deuda bloqueante auditoría` → sin resultados adicionales.
- El repo gana sobre la memoria: todas las citas de abajo se re-verificaron en `51db9b5` (worktree `../playnex-spec-tardio`). Engram no reemplaza `explore.md` ni `spec.md`.

## Evidencia verificada en el repo (re-comprobación de R5)

1. **`confirmPayment` no verifica `expires_at`.** `src/features/payments/lib/confirm-payment.ts:42-48` bloquea `payments FOR UPDATE`; `:65-77` bloquea `orders FOR UPDATE` y selecciona `id, status, currency, total, user_id` **sin `expires_at`**. `:80-82` solo rechaza `order.status !== 'pending_payment'`. Si el pedido sigue `pending_payment` con `expires_at <= now` y el cron no corrió, acepta `payments.status='confirmed'` + `orders.status='paid'` + job `order.paid` (`:116-164`). Esto contradice `specs/pagos/spec.md:61` (“Pedido `pending_payment`, no expirado”).
2. **`expireOrder` no toca pagos y libera stock.** `src/features/checkout/lib/expire-order.ts:17-35` hace `UPDATE orders SET status='expired', updated_at=now() WHERE id=$1 AND status='pending_payment'` y luego `releaseStockForOrder` (`:34`). `src/features/checkout/lib/stock.ts:61-80` pasa `stock_units` `reserved → available` solo para pedidos `expired|cancelled`. No actualiza `payments`.
3. **Confirmación tras `expireOrder` pierde el pago.** Si el pedido ya está `expired`, `confirmPayment` lanza `BusinessError(ORDER_NOT_PAYABLE)` en `:80-82` **antes** de escribir; el pago queda `pending`/`created`. El test existente `tests/pagos/confirm-race.test.ts:156-221` (“pago tardío: confirmPayment tras expireOrder → ORDER_NOT_PAYABLE y pedido queda expired”) fija ese comportamiento y verifica `payments.status === 'pending'`.
4. **Todos los caminos de confirmación comparten el hueco.**
   - QR manual: `src/features/payments/lib/qr-bob.ts:39-69` bloquea `payments FOR UPDATE` antes de llamar a `confirmPayment` (`:42-48`); el `audit_log payments.qr_bob.confirm` se inserta **después** (`:71-84`), así que un 409 no deja rastro del intento.
   - Binance: `src/features/payments/lib/binance-apply-query.ts:37-125` bloquea `payments FOR UPDATE` (`:51-59`), clasifica y en `MATCH` llama a `confirmPayment` (`:119-125`); el webhook (`src/features/payments/lib/binance-webhook.ts:56-160`) y el poll (`src/features/payments/lib/binance-poll.ts:23-87`) comparten ese camino. El webhook además pre-bloquea `payments FOR UPDATE` (`binance-webhook.ts:116-126`) y conserva la TX abierta durante la consulta externa (`:141-154`).
   - Wallet: `payWithWallet` (`confirm-payment.ts:190-216`) crea el pago y llama a `confirmPayment` en la misma TX; el débito `wallet_ledger` (`:93-112`) ocurre antes de verificar el estado del pedido.
5. **Orden de locks actual inconsistente.** `confirmPayment`, `applyBinanceQueryToPayment`, `handleBinancePayWebhook` y `adminConfirmQrBobPayment` bloquean **primero `payments` y luego `orders`**. `expireOrder` bloquea `orders` (vía `UPDATE`) y luego `stock_units`; `rejectHold` bloquea `orders → refunds` (`src/features/antifraud/application/reject-hold.ts:38-110`). No hay garantía de orden único para la carrera confirmación vs expiración.
6. **Cola admin actual oculta el resultado tardío.** `src/features/admin/data/pending-qr.ts:26` filtra `method_code='qr_bob' AND status IN ('created','pending')`; `readPendingQrPayments`/`countPendingQrPayments` (`:41-73`) ordenan FIFO pero no filtran por estado/vencimiento del pedido. Al confirmar un pago de pedido expirado, `adminConfirmQrBobPayment` → `confirmPayment` lanza 409 `ORDER_NOT_PAYABLE` (`specs/admin/spec.md:182,304`) y la UI muestra error genérico; no existe estado “dinero recibido sin pedido pagable”, ni cola de conciliación, ni acción de resolución.
7. **Estados y constraints actuales.** `payments.status` permite `created|pending|confirmed|failed|expired|mismatch` (`db/schema.sql:831` / `.cursor/skills/database/schema/schema.sql:831`); `ck_payment_confirmed` exige `confirmed_at` y `amount_received` solo para `confirmed` (`:817`); `uq_payments_one_confirmed` es único por pedido para `status='confirmed'` (`db/schema.sql:2515`); `uq_payments_one_open` cubre `created|pending` (`:2522`). `audit_log` ya tiene `actor_type`, `actor_user_id`, `action`, `entity_type`, `entity_id`, `before`, `after`, `ip`, `created_at` y trigger append-only (`db/schema.sql:310-324,2627`), pero **no tiene `correlation_id`**.
8. **Precedente de fail-closed y con revisión humana.** `specs/pagos-montos` introdujo `payments.status='mismatch'` + `orders.needs_attention=true` para dinero recibido con monto/moneda que no coincide, sin `order.paid` ni entrega; `binance-apply-query.ts:71-103` lo implementa. La deuda de conciliación de `mismatch` sigue abierta (`specs/pagos-montos/spec.md:251`), pero este ciclo no la mezcla: solo pago tardío.
9. **R2 de `checkout-reanudar` fija la semántica temporal.** `specs/checkout-reanudar/spec.md` AC-R2-1: `pending_payment` con `expiresAt !== null && expiresAt <= now` ⇒ estado efectivo `expired`; `expiresAt > now` o `expiresAt === null` ⇒ `pending_payment` (reloj inyectable). AC-R2-2: lecturas devuelven `expired` efectivo sin escribir DB. AC-R2-3: `startOrderPayment` lanza `ORDER_NOT_PAYABLE` bajo lock. La UI ya muestra “expirado” y ofrece “Volver a comprar” **antes** de que corra el cron; aceptar después un pago de ese pedido como `paid` rompe la promesa de R2 y permite doble compra/doble débito.

## Huecos y decisión de política (D3)

- **Hueco A (cron no corrió; DB `pending_payment`; `expires_at <= now`):** la reserva de stock sigue viva, pero para R2 el pedido ya es efectivamente `expired` y la UI ofrece recompra. Aceptarlo como `paid` crea carrera con una compra nueva del mismo cliente y contradice el contrato visible.
- **Hueco B (cron corrió; `expired`/`cancelled`; stock liberado):** el dinero llega, `confirmPayment` lanza 409, el pago queda abierto y no hay conciliación ni auditoría.
- **Política elegida — sin período de gracia (determinista):** se evalúa **después** de bloquear `orders FOR UPDATE` y antes de cualquier efecto de dinero. Es pagable **si y solo si** `order.status === 'pending_payment'` y (`order.expires_at === null` o `order.expires_at > now`), con un único `now` inyectable (`clock`). En cualquier otro caso se registra como **pago tardío** (`payments.status='late_confirmed'` + caso `payment_late_confirmations` + `orders.needs_attention=true` + auditoría) y **nunca** se emite `order.paid`, antifraude, fulfillment, entrega ni débito wallet. No hay ventana de gracia: el mismo reloj que muestra “expirado” en la UI decide el servidor. `expires_at === null` sigue pagable mientras `pending_payment`, reconciliado con AC-R2-1.
- **Serialización:** orden global de locks para confirmación/expiración: **`orders` → `payments` → (wallet/ledger o `payment_late_confirmations`)**. `expireOrder` debe bloquear explícitamente `orders FOR UPDATE` antes de actualizar y liberar stock (`orders → stock_units`). Se eliminan los pre-bloqueos `payments FOR UPDATE` previos a `orders` de `applyBinanceQueryToPayment`, `handleBinancePayWebhook` y `adminConfirmQrBobPayment`. `rejectHold` ya usa `orders → refunds`; no forma ciclo con `orders → payments`.

## D4 — ¿Reactivar automáticamente el pedido si el stock sigue disponible?

**Recomendación: descartar la reactivación automática en este ciclo.** Evidencia de carreras/sobreventa:

1. **Carrera con compra nueva:** entre `expireOrder` (o el vencimiento efectivo) y la confirmación tardía, otro cliente puede reservar/comprar las mismas unidades `stock_units` (`reserveOwnStock` con `SKIP LOCKED`, `src/features/checkout/lib/stock.ts:15-58`). El stock “liberado” ya no está identificado por el pedido viejo; re-reservar requiere seleccionar unidades nuevas y puede fallar en un ítem dejando una reserva parcial.
2. **Multi-ítem y atomicidad:** reactivar implica re-reservar todas las líneas y revalidar precios/stock; una falla parcial exigiría compensación (saga) dentro de una confirmación de proveedor que no puede fallar silenciosamente.
3. **Contradicción con R2/R3:** la UI ya mostró “expirado” y “Volver a comprar”; el cliente pudo crear y pagar otro pedido. Reactivar el viejo produce dos pedidos pagados, doble débito y doble entrega/stock.
4. **Semántica de `expireOrder`:** la expiración es la frontera contractual; el cron solo materializa en DB lo que el reloj ya declaró. Aceptar antes o después del cron según el momento de ejecución sería no determinista (el resultado dependería de la latencia del worker).
5. **Deuda y alcance:** la opción mínima segura es D1 + D2 + cola admin (registrar, auditar, resolver manualmente). Si negocio quiere reactivación automática, va en un ciclo posterior con spec propia: transacción de re-reserva completa o fallo total, nueva política de expiración/stock, idempotencia contra pagos pendientes/recompra y pruebas de concurrencia multi-ítem. Queda declarada como deuda diferida, no como parte de este apply.

## D5 — Resolución manual

No se integran reembolsos con proveedores de pago (Binance/QR) ni se acredita wallet en este ciclo. La resolución admin solo registra el resultado manual (`resolved_fulfilled_manually`, `resolved_refunded_externally`, `resolved_discarded` con motivo) en `payment_late_confirmations` + auditoría; el dinero se mueve fuera del sistema según el runbook operativo.

## Blast radius (codegraph)

> El worktree `../playnex-spec-tardio` no tiene `.codegraph/` inicializado; el índice vigente está en el workspace principal `/root/proyectos/ecommerce` (mismo `51db9b5`). Se ejecutó `codegraph impact` desde ahí (no se creó índice nuevo). Salida resumida:

- **`confirmPayment`** — 20 símbolos afectados: `confirmPayment`, `payWithWallet` (`src/features/payments/lib/confirm-payment.ts`), `adminConfirmQrBobPayment` (`qr-bob.ts`), `applyBinanceQueryToPayment` (`binance-apply-query.ts`), `pollPendingBinancePayments` (`binance-poll.ts`), `handleBinancePayWebhook` (`binance-webhook.ts`), `confirmQrBob` (`src/features/admin/infra/qr-confirm-adapter.ts`), `start-payment.ts`; tests `confirm-race.test.ts`, `wallet-pay.test.ts`, `qr-bob.test.ts`, `binance-apply-query.test.ts`, y admin vía adapter.
- **`expireOrder`** — 8 símbolos: `expireOrder`, `sweepExpireJobs` (`src/features/checkout/lib/expire-order.ts`), `src/app/api/cron/pagos-tick/route.ts`; tests `expire-order.test.ts`, `confirm-race.test.ts`, `expire-paid-sweep.test.ts`, `tick-budget.test.ts`.
- **`adminConfirmQrBobPayment`** — 6 símbolos: `adminConfirmQrBobPayment`, `qr-confirm-adapter.ts`, `src/features/admin/actions/confirm-qr-payment.ts`; tests `tests/pagos/qr-bob.test.ts`, `tests/admin/qr-confirm.test.ts`.
- **`applyBinanceQueryToPayment`** — 15 símbolos: `applyBinanceQueryToPayment`, `binance-poll.ts`, `binance-webhook.ts`, `src/app/api/webhooks/binance-pay/route.ts`, `src/app/api/cron/pagos-tick/route.ts`; tests `binance-poll.test.ts`, `webhook-redaction.test.ts`, `binance-apply-query.test.ts`.
- **`readPendingQrPayments`** — 9 símbolos: `readPendingQrPayments` (`src/features/admin/data/pending-qr.ts`), `listPendingQrPayments` (`list-pending-qr-payments.ts`), `src/features/admin/actions/pending-qr.ts`, `src/app/(admin)/admin/pedidos/page.tsx`, `admin-pending-qr-panel.tsx`; test `tests/admin/qr-confirm.test.ts`.
- **`releaseStockForOrder`** — 16 símbolos: `stock.ts`, `expire-order.ts`, `reject-hold.ts` (`src/features/antifraud/application/reject-hold.ts`), `fraudAdminCommands`; tests de checkout/antifraude/confirm-race/tick-budget. Este feature **no cambia** su filter de estados, pero depende de que el pago tardío no altere `orders.status` ni dispare release.

Archivos nuevos/tocados previstos (apply futuro): `src/features/payments/lib/confirm-payment.ts` (predicado, lock order, late path), `src/features/payments/lib/late-payment.ts` (o dominio puro equivalente), `src/features/payments/lib/qr-bob.ts`, `binance-apply-query.ts`, `binance-webhook.ts`, `binance-poll.ts`, `src/features/checkout/lib/expire-order.ts`, `src/features/admin/data/late-payments.ts` + application/actions/componentes/ports, migración `db/migrations/NNNN_pagos_pago_tardio.sql`, tests y scripts de suites.

## Paths en scope (explore)

- `specs/pagos-pago-tardio/**`
- `db/migrations/*_pagos_pago_tardio.sql`
- `.cursor/skills/database/schema/schema.sql`
- `.cursor/skills/database/schema/notes.md`
- `db/schema.sql`
- `src/features/payments/**`
- `src/features/checkout/**`
- `src/features/admin/**`
- `src/app/(admin)/admin/**`
- `src/app/api/webhooks/**`
- `src/app/api/cron/**`
- `src/lib/errors/codes.ts`
- `tests/pagos/**`
- `tests/admin/**`
- `tests/checkout/**`
- `scripts/run-pagos-tests.mjs`
- `scripts/run-admin-tests.mjs`

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
