# Explore — checkout-reanudar

> Feature: `checkout-reanudar` (explore + spec). Fecha: 2026-12-14.
> Worktree: `../playnex-spec-reanudar`, rama `spec/checkout-reanudar` desde `origin/main` `51db9b5`.
> Alcance de este ciclo: **solo lectura sobre `src/**`**; únicas escrituras en `specs/checkout-reanudar/**`.
> Riesgo: **ALTO** — toca estado de pedidos, arranque de pagos, token de acceso (que autoriza códigos entregados), datos de `order_items.input_data`, semántica de vencimiento y **dinero recibido tarde**. No es un cambio de UI cosmético.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

## Propiedades del cambio

| Propiedad | Evidencia / decisión |
|---|---|
| **Área sensible** | Pedidos + Pagos + token de pedido (acceso a entregas) + carrito/checkout. Dispara SDD completo y revisión de seguridad. |
| **Camino crítico de dinero** | Sí. R2 cambia cuándo el servidor considera no pagable un pedido (sin tocar `confirmPayment`). R5 documenta un hueco de dinero tardío y lo deja como deuda **BLOQUEANTE** para vender con dinero real. |
| **Contrato HTTP nuevo** | `GET /api/orders/[token]/repurchase` (lectura pura, token-auth, devuelve líneas para repoblar el carrito). Se define contrato en `spec.md` antes del código. También cambia el estado HTTP de `/pedido/[token]` inválido (200 → 404 real). |
| **Autorización por objeto** | El único permiso es el token opaco del pedido (o token de enlace de correo verificado): `getOrderByAccessToken` (`src/features/checkout/lib/order-access.ts:227-253`). El endpoint de recompra usa la misma autorización y responde `404 ORDER_NOT_FOUND` uniforme. |
| **Privacidad / secretos** | El token de pedido da acceso a contenido entregado; R4 obliga **`sessionStorage`**, nunca `localStorage`. El puntero no guarda token de Turnstile, precios, totales, payload QR, contenido de entregas ni credenciales. `inputData` es no secreto y acotado (`specs/storefront/spec.md:218`), pero no se agrega al DTO `OrderStateView` (AC-SF-17/29). |
| **Seguridad situacional** | Rate limit en el nuevo endpoint de lectura (señal: API pública por token) → bucket propio en `CHECKOUT_RL` (30/min IP, análogo a `quoteIp` en `src/features/checkout/lib/rate-limit.ts:36-56`). Headers `no-store` + `no-referrer` ya existen; se suma `X-Robots-Tag: noindex` para pedido y QR. Sin CORS nuevo (mismo origen). |
| **Depende del tiempo** | R2: comparación `expires_at <= now()` con reloj inyectable; hay que cubrir `<`, `==`, `>` y que la lectura no muta la DB. R5: carrera entre cron de expiración y confirmación. |
| **Concurrencia / TOCTOU** | R2 ejecuta el chequeo de expiración **bajo el `FOR UPDATE`** de `orders` en `startOrderPayment` (`order-payment.ts:108-143`) antes de devolver un pago abierto o crear uno. No se toca `confirmPayment` (R5 solo documenta). |
| **Segundo eje obligatorio** | Tiempo (reloj inyectable en expiración/efectiva), contrato (DTO de repurchase + headers HTTP reales), concurrencia/TOCTOU (start pago vs expiración), invariantes de estado (expired no pagable, no writes en lecturas). |
| **Frontend / UX móvil** | R1: Page Visibility + Page Lifecycle (`visibilitychange`, `pageshow` incl. `persisted`) reutilizando el poller existente de 5 s. R3: sin botón muerto; CTA "Volver a comprar" con re-cotización server. R4: aviso de pedido pendiente solo tras confirmación del servidor. |
| **Accesibilidad / copy** | Errores con `role="alert"`, copy en español vía `checkout-error-copy.ts` / `order-status-copy.ts`; el texto de `expired` hoy promete reintento y debe cambiar. Acciones con foco visible y touch target existente (`min-h-11`). |
| **Datos destructivos** | Ninguno. No hay migración, DROP, DELETE ni seed. La recompra solo lee; el pedido nuevo sigue el flujo normal de `createOrder`. |
| **Archivos compartidos** | Aplicar **después** de integrar la apply de `checkout-turnstile` (rama/worktree en curso). `checkout-payment-client.tsx` es editado por ambas; `guest-turnstile-slot.tsx` y `order-recover-client.tsx` solapan el glob `src/features/checkout/**` aunque esta feature no los toque. |
| **Specs sellados** | Este ciclo NO edita ningún spec existente. Las enmiendas necesarias quedan listadas en la tabla de `spec.md`. |
| **Verificación pendiente en apply** | `[NO VERIFICADO]` hoy: (a) HTTP real del 404/headers en runtime Next; (b) bfcache/`pageshow persisted` en un celular real; (c) valor real de `reservation_ttl_minutes` en producción; (d) logs de producción para pedidos pendientes duplicados (acceso a Dokploy/VPS/pg-prod prohibido en este ciclo). |

## Memoria previa consultada

- `mem_current_project` (cwd `../playnex-spec-reanudar`) → proyecto `playnexstore`.
- `mem_context` (post-compaction) → 1 sesión, 197 observaciones; última sesión 2026-12-09. Sin memoria específica nueva de `checkout-reanudar`.
- `mem_search` previo sobre checkout/pagos (paso 0 del explore) y observaciones leídas:
  - **#323** (2026-12-07): faltaba test de pago tardío y el filtro de `releaseStockForOrder`; hoy el test existe (`tests/pagos/confirm-race.test.ts:156-221`) y el filtro está en `src/features/checkout/lib/stock.ts:61-80`. **Sigue abierto** el hueco de conciliación de Pagos para pago tardío (misma conclusión que R5).
  - **#325**: `releaseStockForOrder` filtra `expired|cancelled`; el sweep es de `pagos-tick`. Verificado en repo: `stock.ts:61-80`, `expire-order.ts:14-37`, `src/app/api/cron/pagos-tick/route.ts`.
  - **#321**: Pagos apply cerrado; QR BOB manual, sin conciliación de pagos tardíos. Verificado en `src/features/payments/lib/qr-bob.ts:39-87` y `confirm-payment.ts`.
- **El repo gana**: no hay memoria que contradiga `explore.md`; las tres observaciones se reconfirmaron contra código y tests de `main` `51db9b5`.

## Blast radius (codegraph)

`.codegraph` se inicializó en este worktree (índice: 1.012 archivos, 16.086 nodos, 42.804 edges). Salida real de `codegraph impact` por símbolo a tocar:

- **`startOrderPayment`** — `6 affected symbols`:
  - definición `src/features/checkout/lib/order-payment.ts:94`
  - caller `src/app/api/orders/[token]/payment/route.ts:45` (`POST /api/orders/:token/payment`)
  - tests `tests/pagos/order-payment-guard.test.ts:1`, `tests/storefront/order-payment.test.ts:1`
- **`readOrderHeader`** — `11 affected symbols`:
  - definición `src/features/checkout/lib/order-read.ts:110`
  - `readOrderState` (`order-read.ts:132`), `readOrderStateWithDelivery` (`order-read.ts:148`)
  - `PedidoBody` (`src/app/(shop)/pedido/[token]/page.tsx:66`), `loadQrState`/`QrBody` (`src/app/(shop)/checkout/pago/[token]/qr/page.tsx:57,68`)
  - `GET /api/orders/:token` (`src/app/api/orders/[token]/route.ts:41`)
  - tests `tests/storefront/order-read.test.ts:1`
- **`readOrderState`** — `5 affected symbols`: definición `order-read.ts:132`, `GET /api/orders/:token` y tests de order-read.
- **`startOrderStatusPoll`** — `6 affected symbols`:
  - definición `src/features/checkout/lib/order-status-poller.ts:59`
  - hook `useOrderStatus` (`src/features/checkout/lib/use-order-status.ts:21`)
  - `OrderAccessPanel` (`src/features/checkout/components/order-access-panel.tsx:39`)
  - tests `tests/storefront/order-status-poller.test.ts:1`
- **`useOrderStatus`** — `5 affected symbols`: hook, `OrderAccessPanel`, `PedidoBody` (`/pedido/[token]`).
- **`OrderAccessPanel`** — `4 affected symbols`: componente, `PedidoBody`, `PedidoPage` (`pedido/[token]/page.tsx:29`).
- **`QrPaymentView`** — `4 affected symbols`: componente, `QrBody`, `CheckoutPagoQrPage` (`checkout/pago/[token]/qr/page.tsx:22`).
- **`confirmPayment`** — `20 affected symbols` (solo lectura/auditoría R5; **no se modifica**): `confirm-payment.ts:23`, `payWithWallet:190`, `adminConfirmQrBobPayment` (`qr-bob.ts:39`), `applyBinanceQueryToPayment` (`binance-apply-query.ts:37`), tests `confirm-race.test.ts`, `wallet-pay.test.ts`, `qr-bob.test.ts`, admin `qr-confirm-adapter.ts`.
- **`expireOrder`** — `8 affected symbols` (sin cambios): `expire-order.ts:14`, `sweepExpireJobs:44`, cron `pagos-tick`, tests `expire-order`, `confirm-race`, `expire-paid-sweep`, `tick-budget`.
- **`releaseStockForOrder`** — `16 affected symbols` (sin cambios; contexto R5): `stock.ts:61`, `expire-order.ts`, `antifraud/application/reject-hold.ts:38`, `antifraud/admin/commands.ts:147`, tests de idempotencia/stock/paid/reject-hold.

**Flujos conectados que el plan debe respetar** (por llamadores/consumidores):

1. `/checkout/pago` → `CheckoutPaymentClient` crea pedido (`POST /api/orders`), limpia carrito (`checkout-payment-client.tsx:169-176`) y navega a QR o `/pedido/[token]`. Acá nace el puntero R4 (archivo compartido con `checkout-turnstile`).
2. `/checkout/pago/[token]/qr` → RSC `readOrderHeader` + `readLastPayment` → `QrPaymentView` (hoy sin poll). R1/R2/R3/R6.
3. `/pedido/[token]` → RSC `getOrderDeliveryView` + `readOrderStateWithDelivery` → `OrderAccessPanel` + `useOrderStatus` → poll de 5 s. R1/R2/R3/R6.
4. `GET /api/orders/[token]` → `readOrderState`; lo consumen poll de pedido, banner R4 y (nuevo) poll de QR. Cualquier cambio de contrato de lectura impacta a los tres.
5. `POST /api/orders/[token]/payment` → `startOrderPayment`; impacta al reintento de `OrderAccessPanel` y `QrPaymentView`. R2 cambia su rechazo por vencimiento.
6. Carrito: `cart-view-client.tsx` (lectura localStorage), `use-cart`, `cart-store` → `CheckoutViewClient` (`quote` server) → `CheckoutPaymentClient`. R3 (repoblar con `addLine`) y R4 (banner en `/carrito`, `/checkout`, `/checkout/pago`).
7. Pedidos/Pagos/Admin: `confirmPayment`, `adminConfirmQrBobPayment`, `applyBinanceQueryToPayment`, `expireOrder`, `releaseStockForOrder`, cola admin de QR pendientes. R5 es auditoría de lectura; no se tocan.

## Evidencia por requisito

### R1 — tick inmediato al volver del banco (`visibilitychange` / `pageshow`) y redirect QR

- El poller existente (`src/features/checkout/lib/order-status-poller.ts:8,26-43,59-84`) hace una lectura inmediata + `setInterval` de `ORDER_POLL_INTERVAL_MS = 5000`; **no escucha eventos de visibilidad ni ciclo de vida**. `tick` no deduplica ni protege contra respuestas fuera de orden (`:68-78`).
- `/pedido/[token]`: `useOrderStatus` (`src/features/checkout/lib/use-order-status.ts:21-42`) cablea `startOrderStatusPoll` en `useEffect`; solo corre el intervalo de 5 s. `OrderAccessPanel` no tiene otro timer.
- QR: `QrPaymentView` (`src/features/checkout/components/qr-payment-view.tsx`) **no hace poll de estado**. Solo tiene countdown visual de 1 s (`:56-65`) y `retryPayment` (`:73-98`). La página QR redirige a `/pedido/[token]` en SSR si no hay pago QR abierto o si `payment.status === "confirmed"` (`src/app/(shop)/checkout/pago/[token]/qr/page.tsx:72-75`), pero no si el pago se confirma mientras la pantalla está abierta.
- Al salir a la app bancaria y volver, el celular puede congelar timers o recargar/restaurar la pestaña (bfcache). Sin `visibilitychange`/`pageshow`, el usuario espera hasta 5 s (o más si el timer quedó pausado) sin refresco inmediato. `[NO VERIFICADO]` en dispositivo real el comportamiento exacto de bfcache/timers; se prueba con eventos falsos en unit tests y smoke manual en apply.
- Decisión de diseño: extender el poller (mismo archivo/API) con listeners a `document`/`window` inyectables, mantener **un solo** `setInterval` de 5000 ms, y agregar guardia de secuencia para que una respuesta vieja no pise una nueva. `/pedido` lo usa vía `useOrderStatus`; QR lo usa directo con el mismo poller. En QR, resultado con `order.status` confirmado (`paid`/`fulfilling`/`completed`) → `router.replace(/pedido/[token])` y limpieza de puntero; sin bucles de redirect.

### R2 — vencimiento efectivo en lectura y `startOrderPayment`

- La lectura de pedido devuelve `order.status` crudo de la DB: `getOrderByAccessToken` → `loadOrderByTokenHash`; `readOrderHeader` (`src/features/checkout/lib/order-read.ts:110-126`) mapea `order.status` sin evaluar `expires_at`; `readOrderState` (`:132-142`) y `readOrderStateWithDelivery` (`:148-156`) lo usan. La página `/pedido` y `/checkout/pago/[token]/qr` y `GET /api/orders/[token]` leen por acá.
- `startOrderPayment` (`src/features/checkout/lib/order-payment.ts:94-177`):
  - lock de `orders` `FOR UPDATE` (`:108-124`), chequeo `order.status !== "pending_payment"` (`:127-129`);
  - `loadLatestPayment` (`:131`); si `needs_attention` o pago `mismatch` → `ORDER_NOT_PAYABLE` (`:134-136`);
  - **si hay pago abierto (`created`/`pending`) lo devuelve directo (`:137-143`) sin mirar `expires_at`**;
  - recién en `:145` usa `const expiresAt = order.expires_at ?? new Date()` para `startPaymentInTx` (`:146-163`). Un pedido con `expires_at` ya vencido y estado DB todavía `pending_payment` (cron no corrió) **devuelve el pago abierto o crea uno nuevo** con expiración pasada.
- La columna `orders.expires_at` se setea en `createOrder` (`src/features/checkout/lib/create-order.ts:253-258`) y se reserva stock hasta ese instante (`stock.ts:19-54`). El cron `sweepExpireJobs` (`expire-order.ts:44-115`) corre por `pagos-tick`; entre el vencimiento de reloj y el sweep el estado DB sigue `pending_payment`.
- Código existente `ORDER_NOT_PAYABLE`: `src/lib/errors/codes.ts:34` (HTTP 409 en `:155`, mensaje `:267`). Copy UI: `src/features/checkout/lib/checkout-error-copy.ts:84-88` (title `"Este pedido ya no admite pago"`, action `"Revisá el estado del pedido"`, severity `banner`).
- UI actual ante error de reintento:
  - `OrderAccessPanel` (`src/features/checkout/components/order-access-panel.tsx:126-146`) muestra solo `checkoutErrorCopy(retryError).title`; **no renderiza `action`**.
  - `QrPaymentView` (`src/features/checkout/components/qr-payment-view.tsx:159-163`) muestra un texto genérico hardcodeado `"No pudimos reintentar el pago. Probá de nuevo en unos segundos."`, **no usa `checkoutErrorCopy`** y el botón sigue visible para reintentar (botón muerto si el servidor responde 409).
- Decisión: función pura de estado efectivo (mismo comparador en lectura y en `startOrderPayment`) con `clock` inyectable; `order.status === "pending_payment" && expiresAt !== null && expiresAt <= now` ⇒ `"expired"` en la vista/serialización, sin escribir DB. En `startOrderPayment`, el chequeo va **antes** de `loadLatestPayment`/devolver pago abierto, bajo el lock, y lanza `ORDER_NOT_PAYABLE` sin crear ni modificar filas. No se modifica `confirmPayment` (R5).

### R3 — UI de pedido expirado y "Volver a comprar"

- `OrderAccessPanel`: `const RETRYABLE = new Set(["pending_payment", "expired"]);` (`src/features/checkout/components/order-access-panel.tsx:18`). `canRetry` exige además `payment !== null` y `payment.status !== "mismatch"` (`:45-50`). Con pedido expirado **sí** ofrece "Reintentar pago" (`:126-135`) → `POST /payment` (`:57-65`). Al no implementar R2 todavía, ese POST puede devolver o crear un pago vencido; con R2 devolverá 409.
- `QrPaymentView`: para vencido (`expiredByTime || CLOSED_STATUSES`) (`:67-69`) muestra copy `"El tiempo para pagar venció. Podés reintentar el pago."` (`:128-132`) y botón **"Reintentar pago"** (`:149-165`) que hace `POST /payment` con `qr_bob` (`:73-98`).
- Copy de estado: `src/features/order-confirmation/lib/order-status-copy.ts:47-52` dice `"Venció el tiempo para pagar y el pedido no se cobró. Podés reintentar el pago desde esta pantalla."` → contradice R3; se actualiza.
- Líneas del pedido para repoblar:
  - El DTO de vista de Entrega **no expone `variantId` ni `inputData`**: `OrderDeliveryItemDTO` (`src/features/entrega/application/get-order-delivery-view.ts:16-24`) solo tiene `productTitle`, `variantName`, `quantity`, `fulfillmentStatus`, `deliveredAt`, `content`.
  - La tabla `order_items` **sí** tiene `variant_id`, `quantity`, `input_data` (`db/migrations/0001_baseline.sql:309-336`; schema canónico `.cursor/skills/database/schema/schema.sql:700-727`). `inputData` se guardó validado en `createOrder` (`specs/storefront/spec.md:218`; schema `src/features/checkout/lib/contract.ts:16-57`).
  - `CartLine` requiere `{ variantId, quantity, inputData, display }` (`src/features/cart-view/lib/cart-state.ts:16-30`); `addLine` normaliza cantidad `[1,10]`, fusiona por `lineKey(variantId,inputData)` y respeta `MAX_LINES=20` (`:164-195`). El carrito no guarda moneda; el quote/create siempre recotizan en servidor (`quoteOrder`, `createOrder`). `CheckoutPaymentClient` borra el carrito **al crear** el pedido (`checkout-payment-client.tsx:169-176`), no al pagar; R3 no cambia eso.
  - Conclusión: se necesita un **lector de recompra propio de Checkout** (`GET /api/orders/[token]/repurchase`) que, con el mismo token-auth, lea `order_items` + catálogo actual y devuelva líneas seguras para `addLine` con datos de display actuales. No puede meter `inputData` en `OrderStateView` (rompería allowlist AC-SF-17/29). Entrega AC-E18 (`specs/entrega-chat/spec.md:243`) dice que su lector es "el único que consulta `order_items`+`deliveries` para armar la vista": este lector no consulta `deliveries` ni arma la vista; se anota enmienda futura para que quede explícito.
  - Precio/stock: la recompra solo arma el carrito (identidad + display); al pagar, el pedido nuevo pasa por `POST /api/orders/quote` y `POST /api/orders` con re-cotización server, reserva y Turnstile (invitado) como siempre (`create-order.ts:194-207,225-241`). El endpoint de recompra es **solo lectura**, rate-limited, no toca stock ni crea pedido.
- Acción UI: extraer un componente/hook reutilizable de recompra para `OrderAccessPanel` y `QrPaymentView` (hoy no hay ninguno); botón "Volver a comprar" solo cuando el estado efectivo es `expired` (y no en `pending_payment`); tras agregar líneas navegar a `/carrito`. Eliminar "Reintentar pago" del estado expirado en ambas pantallas.
- Tests/UI: el repo no monta DOM en tests (`tests/admin/email-templates-ui.test.ts:9-11` lo declara); los sentinels de UI se hacen con helpers puros + asserts estáticos sobre el componente, más smoke en navegador. No hay tests actuales de `OrderAccessPanel` ni `QrPaymentView` (grep en `tests/` sin resultados).

### R4 — puntero de pedido pendiente en `sessionStorage`

- Carrito: `CART_STORAGE_KEY = "pnx.cart.v1"` en `localStorage` (`src/features/cart-view/lib/cart-state.ts:12`; adaptador `cart-storage.ts:33-48`). No existe hoy ningún puntero de pedido pendiente ni uso de `sessionStorage` para pedidos (`rg` en `src/features/checkout` y `cart-view` sin resultados).
- `CheckoutPaymentClient` conoce tras `201`: `result.accessToken` (= token del pedido), `result.expiresAt`, método elegido y `guestEmail` del formulario (`checkout-payment-client.tsx:163-176`; `CreateOrderResult` en `create-order.ts:73-84`). Es el único punto donde nacen los datos del puntero. Archivo **compartido con checkout-turnstile**.
- Superficies para el aviso: `/carrito` (`CartViewClient`, con rama de carrito vacío `:29-31`), `/checkout` (`CheckoutViewClient`, también con rama vacía `:67-69`) y `/checkout/pago` (`CheckoutPaymentClient`, para recargar en el paso de pago). El aviso debe renderizarse también cuando el carrito está vacío (caso típico: el carrito se vació al crear el pedido).
- Confirmación server: se reutiliza `fetchOrderState` (`order-status-poller.ts:26-43`) contra `GET /api/orders/[token]`; el banner solo se muestra si la respuesta 200 trae `order.status === "pending_payment"` (con R2 ya es estado efectivo: vencido ⇒ `expired` ⇒ se borra puntero). Si la respuesta es 404/otro estado ⇒ borrar puntero. Si hay error de red/5xx/429 ⇒ no mostrar banner y conservar puntero (no se puede confirmar; no se inventa estado).
- Seguridad: `sessionStorage` y no `localStorage` porque el token abre `/pedido/[token]` con códigos entregados y hay equipos compartidos. Sin persistir `captchaToken` de Turnstile (un solo uso, `specs/checkout/spec.md:109`) ni precios/totales/payload QR/líneas. El puntero se valida al leer (versión, token longitud ≤256, `methodCode` allowlist, `expiresAt` ISO, `guestEmail` string/null): archivo corrupto o `sessionStorage` inaccesible ⇒ ignorar y borrar sin crash, sin mismatch de hidratación (se lee después de montar). El `guestEmail` se guarda solo para invitado y nunca se muestra en el DOM del banner.
- El banner no decide por reloj local: siempre pide confirmación al servidor (R4: "si el puntero existe y el servidor confirma que sigue pendiente").

### R5 — pago tardío (auditoría de solo lectura)

**Qué hace hoy Pagos al confirmar un pago:**

1. `confirmPayment` (`src/features/payments/lib/confirm-payment.ts:23-170`) bloquea `payments` `FOR UPDATE` (`:43-48`) y `orders` `FOR UPDATE` (`:65-77`). Solo verifica `payment.status` (`created|pending`, si no `ORDER_NOT_PAYABLE`, `:61-63`) y `order.status === "pending_payment"` (`:80-82`). **No lee ni compara `orders.expires_at`** (`SELECT ... FROM orders` en `:72-76` no trae `expires_at`).
2. Si pasa, en la misma TX actualiza `payments.status='confirmed'` (`:116-131`), `orders.status='paid'` (`:134-141`) y encola `order.paid` (`:143-164`). No toca `stock_units`: el stock reservado sigue `reserved` (`releaseStockForOrder` solo libera `expired|cancelled`, `src/features/checkout/lib/stock.ts:61-80`; test `tests/checkout/expire-paid-sweep.test.ts:96`).
3. `expireOrder` (`src/features/checkout/lib/expire-order.ts:14-37`) hace `UPDATE orders SET status='expired' WHERE id=$1 AND status='pending_payment'` y luego `releaseStockForOrder` → unidades `reserved` pasan a `available`. **No actualiza `payments`** (un pago `pending`/`created` de un pedido expirado queda abierto).
4. Si el pago llega después de `expireOrder`: `confirmPayment` ve `order.status='expired'` y lanza `ORDER_NOT_PAYABLE` (`:80-82`) antes de escribir; el pago queda en su estado previo. Test existente: `tests/pagos/confirm-race.test.ts:156-221` ("pago tardío: confirmPayment tras expireOrder → ORDER_NOT_PAYABLE y pedido queda expired") verifica además que `payments.status` sigue `pending`. `adminConfirmQrBobPayment` (`src/features/payments/lib/qr-bob.ts:39-69`) y `applyBinanceQueryToPayment` (`binance-apply-query.ts:119-125`) delegan en `confirmPayment`, así que ambos caminos fallan igual.
5. **No hay test ni chequeo de `expires_at` cuando la orden sigue `pending_payment` (cron aún no corrió)**: `tests/pagos/confirm-race.test.ts` solo tiene los tests de concurrencia simultánea (`:64`) y pago tardío post-`expireOrder` (`:156`); `confirm-payment.ts` no menciona `expires_at`. Contradicción documental: `specs/pagos/spec.md:61` declara precondición "Pedido `pending_payment`, no expirado" pero el código no la verifica.
6. Cola admin "Pagos por confirmar" (`src/features/admin/data/pending-qr.ts:26,36-38`): filtra solo `method_code='qr_bob' AND status IN ('created','pending')`; **no filtra por estado del pedido ni `expires_at`**. Un pago de un pedido expirado sigue apareciendo; al confirmarlo, `adminConfirmQrBobPayment` → `confirmPayment` lanza `ORDER_NOT_PAYABLE` 409 (`specs/admin/spec.md:182`, `:304`) y la UI muestra el error. No hay estado de "dinero recibido sin pedido pagable", ni acción de devolución/conciliación, ni registro del intento fallido (el audit de QR se inserta después de `confirmPayment`, `qr-bob.ts:71-84`, así que un 409 no deja audit).

**Huecos concretos**

- **Hueco A (cron no corrió, `expires_at` vencido, DB `pending_payment`):** `confirmPayment` acepta y marca `paid` (stock reservado intacto, no hay sobreventa). No hay huella de que el pago llegó tarde. Con R2, la UI ya muestra el pedido como expirado y ofrece "Volver a comprar" **antes** del cron: el usuario podría pagar el QR viejo mientras el banco procesa y además crear un pedido nuevo ⇒ dos pedidos pagados y doble débito sin alerta.
- **Hueco B (cron corrió, pedido `expired`/stock liberado, dinero recibido):** `confirmPayment` rechaza con `ORDER_NOT_PAYABLE`; el pago queda `created`/`pending`; la cola admin lo lista pero confirmar siempre falla 409; no existe conciliación ni registro del dinero recibido; el stock pudo venderse a otro. Es un hueco de dinero real.
- No se encontró conciliación equivalente en `specs/pagos/spec.md`, `specs/antifraude/spec.md` ni `specs/admin/spec.md` (búsqueda de `tardío|expired|ORDER_NOT_PAYABLE|conciliaci`); `specs/antifraude/spec.md:220` (AC-G5) solo trata stock `reserved` de un pedido `paid` en demora/retención y da por cerrado el filtro de release (hoy en `stock.ts:61-80`), sin cubrir dinero recibido sobre pedido expirado.
- **Propuesta mínima para spec (no se implementa en este ciclo):** registrar **deuda BLOQUEANTE** para vender con dinero real y dejar especificada la conciliación mínima para una spec aparte: (a) al recibir una confirmación sobre pedido no pagable, persistir evidencia del intento (sin cambiar `orders.status`) y marcarlo para atención admin; (b) cola admin "Pagos tardíos / no conciliables" visible (el filtro actual de pendientes QR la oculta tras un 409); (c) runbook de devolución/recompra manual. Hasta eso, el go-live con dinero real queda bloqueado.

**`reservation_ttl_minutes` — valor efectivo, default y dónde se lee**

- Columna: `store_settings.reservation_ttl_minutes integer DEFAULT 15 NOT NULL CHECK (> 0)` (`db/migrations/0001_baseline.sql:117`; schema `.cursor/skills/database/schema/schema.sql:1229,1245`).
- **Default efectivo tras migraciones: 20 minutos.** `db/migrations/0019_proveedores_admin.sql:133-136` hace backfill `UPDATE store_settings SET reservation_ttl_minutes = 20 WHERE reservation_ttl_minutes = 15` para igualar el comportamiento de la constante previa; el `down` de esa migración revierte a 15 (`:228-230`). La fila semilla nace con default 15 (`0001_baseline.sql:121` `INSERT INTO store_settings DEFAULT VALUES`) y la `up` la lleva a 20. `[NO VERIFICADO]` el valor real en la DB de producción (no se consulta pg-prod en este ciclo; puede haberse editado desde Admin).
- Dónde se lee: `loadCheckoutSettings` en `src/features/checkout/lib/create-order.ts:124-140` (`SELECT reservation_ttl_minutes ... FROM store_settings WHERE id = true`); sin fila lanza `CONFIG_MISSING` (`:135`). Se usa en `createOrder` para calcular `expiresAt = now + ttl * 60_000` (`create-order.ts:253-258`), que se persiste en `orders.expires_at` (`:368`) y se pasa a `startPaymentInTx` como `expiresAt` (`:442,501`) y a la reserva (`reservedUntil`, `:433`). Test que demuestra que no es constante: `tests/checkout/create-order.test.ts:279-310` (AC-PRECIOS-4).
- La UI admin permite ver/editar el valor (`src/features/admin/data/settings.ts:38-83`, `catalog-admin-ops.ts:633-702`).
- **Recomendación sin cambiarlo:** mantener 20 min (cubre ida/vuelta a la app del banco con margen razonable; cambiarlo multiplica reserva de stock y no resuelve por sí solo la recarga de pestaña). R2/R4 dan recuperación real; si operaciones quiere ajustarlo, ya es configurable por `store_settings` sin deploy. Este spec no modifica TTL.

### R6 — 404 HTTP real y headers `noindex` / `no-referrer`

- `/pedido/[token]`: `PedidoPage` envuelve todo `PedidoBody` en `<Suspense fallback={<PedidoFallback />}>` (`src/app/(shop)/pedido/[token]/page.tsx:52-54`); `PedidoBody` hace `await params`, consulta Entrega + estado y llama `notFound()` dentro del `catch` (`:66-85`). El fallback inicia streaming con 200; luego `notFound()` solo cambia la UI en el stream.
- Documentación Next 16 en `node_modules/next/dist/docs/01-app/02-guides/streaming.md`:
  - `:613-617`: una vez que empieza el streaming los headers/status ya se enviaron; `notFound()` mid-stream no puede devolver 404 y Next inyecta `<meta name="robots" content="noindex">`.
  - `:619-648`: para devolver 404, `notFound()` debe ir **antes** del boundary `<Suspense>`; ejemplo con `await params` + chequeo de existencia en la page.
  - `:673-675`: **con Cache Components** el shell prerenderizado ya inicia 200 aunque el chequeo sea antes; ahí el 404 request-time requiere Proxy. `next.config.ts` de este repo **no** habilita `cacheComponents` (solo `output`, `turbopack`; verificado en `next.config.ts:9-16`), así que aplica la regla general; `[NO VERIFICADO]` hasta el test HTTP real en apply (el apply deberá revalidar que el build/start devuelva 404; si en el futuro se habilita Cache Components, este AC exige revisar el mecanismo).
- `src/features/order-confirmation/components/order-not-found.tsx` es la UI 404 genérica; `not-found.tsx` de `/pedido/[token]` la renderiza (`src/app/(shop)/pedido/[token]/not-found.tsx`).
- Headers actuales: `src/proxy.ts:13-27` define `NO_STORE_PREFIXES` con `/pedido` y `/checkout/pago`; `:36-42` setea `Cache-Control: no-store` y `Referrer-Policy: no-referrer`; matcher `:44-58` cubre `/pedido/:path*` y `/checkout/pago/:path*`. **No setea `X-Robots-Tag`/`noindex`**; `metadata` global solo existe en `src/app/layout.tsx:12` (sin `robots`); no hay `metadata`/`generateMetadata` en las páginas de pedido ni QR (`rg robots` sin resultados en `src/app/(shop)/pedido`, `src/app/(shop)/checkout/pago`). Para el 404 real (no `notFound()` mid-stream) Next no inyecta meta; y las páginas válidas de pedido/QR hoy no tienen ningún `noindex`. `[NO VERIFICADO]` si `X-Robots-Tag` puesto en `proxy.ts` se conserva en la respuesta 404/streaming de Next; el test HTTP de apply debe comprobarlo (headers tests actuales solo llaman a `proxy()` directo, `tests/storefront/headers.test.ts:48-75`).
- Decisión: validar token/lectura mínima antes de cualquier `<Suspense>` en `/pedido/[token]` para que `notFound()` ocurra antes del streaming; agregar `X-Robots-Tag: noindex` en proxy para `/pedido` y `/checkout/pago`, manteniendo `no-referrer` y `no-store`; AC de test HTTP real.

### Fuera de alcance — por qué (se documenta en spec)

1. **Persistir `Idempotency-Key` entre sesiones.** En `createOrder` el captcha de invitado se verifica **antes** de mirar idempotencia: `create-order.ts:196-207` (`deps.captcha.verify`) y recién `:225-242` `hashIdempotencyRequest`/`lookupIdempotencyKey`. Turnstile es de un solo uso (`specs/checkout/spec.md:109`): reutilizar la key en un reintento tras recarga volvería a exigir un token nuevo que el servidor verifica antes de encontrar la key, y si se reordenara para consultar idempotencia antes del captcha cambiaría la frontera de seguridad y el flujo de `create-order.ts` (cubierto con mutation `break: 100` en `stryker.checkout.config.json`, aunque `create-order.ts` no está en `mutate`, el invariante de tests/mutation del checkout sí). Reordenar = cambio de contrato de seguridad, fuera de este alcance. **Logs de pedidos pendientes duplicados:** `[NO VERIFICADO]` — no hay logs en el repo y este ciclo prohíbe tocar Dokploy/VPS/pg-prod; no se pudo revisar producción. Se deja como pregunta operativa para el dev.
2. **"Reenviar enlace" por correo en `/pedido/recuperar`.** Depende de entregabilidad SPF/DKIM/DMARC pendiente (documentado en `docs/email/deliverability.md` §3–5 y `specs/plantillas-correo/verify.md:55`, AC-EM-22 manual del dev; `From`/DNS reales no verificados). No se agrega un flujo de correo que hoy cae en spam.
3. **No vaciar el carrito hasta el pago.** Decisión explícita: `CheckoutPaymentClient` limpia el carrito al crear el pedido (`checkout-payment-client.tsx:169-176`); cambiar ese comportamiento altera el flujo de checkout y la prevención de pedidos duplicados. R3 repone desde las líneas del pedido y R4 avisa del pendiente.

## Archivos compartidos con la apply de `checkout-turnstile` en curso

La rama `spec/checkout-turnstile` y el worktree `../playnex-apply-turnstile` (commits `645290f`, `a52a0f8`, `acc6c46` vistos) modifican los mismos archivos cliente. **Esta apply debe hacerse después de integrar `checkout-turnstile`**:

| Archivo | Uso por `checkout-turnstile` | Uso por `checkout-reanudar` | Conflicto esperado |
|---|---|---|---|
| `src/features/checkout/components/checkout-payment-client.tsx` | site key runtime, widget real, reset/estado Turnstile | guardar puntero R4 tras `201` + montar banner de pendiente | **Alto**: ambos editan el submit/JSX; rebase obligatorio después de integrar Turnstile |
| `src/features/checkout/components/guest-turnstile-slot.tsx` | widget Turnstile real | **No se toca** (solo solapa glob `src/features/checkout/**`) | Bajo / ninguno; coordinar orden de merge |
| `src/features/checkout/components/order-recover-client.tsx` | widget Turnstile en recuperar | **No se toca** (R4 no pide banner en recuperar) | Bajo / ninguno; coordinar orden de merge |

## Paths en scope

- `specs/checkout-reanudar/**`
- `src/features/checkout/**`
- `src/features/cart-view/**`
- `src/features/order-confirmation/**`
- `src/app/(shop)/pedido/**`
- `src/app/(shop)/checkout/pago/**`
- `src/app/api/orders/**`
- `src/proxy.ts`
- `tests/storefront/**`
- `tests/checkout/**`
- `tests/pagos/**`

> Todos los globs tienen ≥2 segmentos literales (o son archivo literal exacto). No incluye `src/features/pagos/**` ni `src/features/admin/**`: R5 es solo auditoría/documentación, no se implementa. `tests/pagos/**` entra solo si hace falta agregar un test de regresión/evidencia de expiración sin modificar Pagos.
