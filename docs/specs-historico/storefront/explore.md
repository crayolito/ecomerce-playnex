# Explore — Storefront (camino de venta real)

> Feature: `storefront` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-08
> Fase: `sdd-explore` (solo lectura sobre `src/`, `db/`, `tests/`, `specs/`). Única escritura: este archivo.
> Runtime declarado: **Next.js 16.4.6 self-hosted** (`next.config.ts` → `output: "standalone"`, `cacheComponents: true`; recuperado de `package.json`).

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

## Memoria previa consultada

- **#1725** (decision) *Cierre Checkout+Pagos 2026-12-07* → deuda abierta confirmada: `payment_methods.currency` es `USDT` y **no se compara** contra `orders.currency`; `pagos-tick` invoca `sweepExpireJobs` (checkout) desde el cron de pagos; faltan tests de confirmaciones simultáneas y pago tardío post-expire.
- **#1720** (architecture) *Checkout U6 mutation* → el set de Stryker **excluye `create-order` a propósito** (“mutar create-order con PG colgaba horas”); se mutan sólo módulos puros. Implica: el gate de mutación no cubre el cableado que agrega Storefront.
- **#1718** (discovery) *Checkout apply* → `test:checkout` 24/24 sobre PG local `:5433` con migraciones 0001–0004; la medición de mutación de `create-order` dio **46.67** (bajo `break: 100`) → roja conocida, scopeada fuera.
- **#1727** (bugfix) *releaseStockForOrder filtro expired|cancelled* → deuda declarada `D-STOCK-PAID`: el stock `reserved` de un pedido `paid` no se limpia (`reserved_until`/allocated). **Verificado en código** (ver deuda abajo).
- **#1688** (session_summary) *Maquetar vista Carrito* → el carrito nace como maqueta estática (SDD mediana `cart-view`, opt-out de tests). **Desactualizada** en “Header sin cablear”: hoy `store-header.tsx:148` sí enlaza a `/carrito` → gana el repo.

---

## Resumen ejecutivo

El **backend de dinero ya está escrito y probado** (create-order, stock, idempotencia, pagos Binance, webhook, cron), pero **no está expuesto**: no existe route handler ni server action que reciba un carrito real. La tienda es una **maqueta estática** alimentada por `data/*.ts`: carrito con `useState` sobre mocks, checkout/pago/QR con totales de fixture, confirmación de pedido con mocks `pnx-1001..1003`.

- **Real (server, con tests):** `createOrder` (`src/features/checkout/lib/create-order.ts:158`), `startPaymentInTx` (`src/features/payments/lib/start-payment.ts:49`), `createPayment`/`confirmPayment`, webhook Binance (`src/app/api/webhooks/binance-pay/route.ts`), tick (`src/app/api/cron/pagos-tick/route.ts`), `getOrderByAccessToken`/`recover`/`claim`/`link` (`src/features/checkout/lib/order-access.ts`), formateadores (`src/lib/currency/money.ts`), errores RFC 9457 (`src/lib/errors/**`), sesión (`src/lib/session/**`).
- **Mock (UI):** carrito, checkout paso 1, selección de método, pantalla QR (countdown + QR placeholder), confirmación de pedido por id corto.
- **Falta cablear:** `POST createOrder` (job 1), lectura de estado de pago/pedido por HTTP, carrito real (estado + persistencia + ítem con `variantId`), `OrderDeliveryViewDTO` real, mapeo estado→copy, headers `no-store`/`no-referrer`, decisión única de moneda en UI.

---

## Blast radius (codegraph)

Salida de `codegraph_explore` (las cifras son “callers” reales del índice, no conteo a ojo):

| Símbolo | Consumidores / tests |
|---|---|
| `createOrder` (`create-order.ts:158`) | 5 callers, **todos tests**: `tests/checkout/create-order.test.ts`, `expire-order.test.ts`, `expire-paid-sweep.test.ts`, `order-access.test.ts`, `release-stock-paid.test.ts`. **Cero callers en `src/`.** |
| `startPaymentInTx` (`start-payment.ts:49`) | Solo lo llama `createStartPaymentPort` (`start-payment.ts:29`); el adapter no tiene composition root en `src/`. |
| `getOrderByAccessToken` (`order-access.ts:62`) | 4 callers: `src/app/(shop)/pedido/[id]/page.tsx` + interno; tests `order-access.test.ts`. |
| `recoverOrdersByGuestEmail` / `claimOrderIssue` / `linkGuestOrderToUser` (`order-access.ts:130,162,232`) | 1 caller cada uno, **solo tests** (`order-access.test.ts`). |
| `formatVariantPrice` (`format-variant-price.ts:9`) | **22 callers** (admin, emails, carrito, checkout, pedido). Sin tests dentro de 3 hops. |
| `formatCents` / `formatMoney` (`src/lib/currency/money.ts:29,33`) | 7 / 11 callers; cubiertos sólo vía `tests/catalogo/store-catalog.test.ts`. |
| `CartViewClient` (`cart-view-client.tsx:21`) | 2 callers en `src/app/(shop)/carrito/page.tsx`; **sin tests**. |

`db/migrations/0004_checkout.sql` y `0005_pagos.sql` ya aplican estados/constraints; tocar el esquema arrastra Checkout/Pagos/Antifraude (riesgo de infra).

---

## Propiedades del cambio

| Propiedad | Pregunta | Respuesta (evidencia) |
|---|---|---|
| **Reversible** | ¿Se revierte con un revert o deja estado migrado? | **Parcial.** UI/mock se revierte con PR. Cablear `createOrder` **escribe** `orders`, `order_items`, `stock_units`, `idempotency_keys`, `jobs` (`create-order.ts:296-411`) y crea `payments` (vía `start-payment.ts:68`). No reversible. |
| **Quién consume** | ¿Alguien externo al repo depende de la respuesta/evento? | Hoy no hay contrato HTTP público. Binance Pay es **externo** (webhook + Query) y el contrato de `/pedido` se comparte con `specs/entrega-chat`. Al publicar el endpoint, el shape de `CreateOrderResult` (`create-order.ts:73-84`) se vuelve contrato. |
| **Cuándo corre** | ¿Corre sin humano? | Sí: `POST /api/cron/pagos-tick` (expire sweep + poll Binance, `route.ts:22-52`) y webhook (push). Requiere presupuesto de queries/solapamiento (`database/SKILL.md`). |
| **Qué volumen** | ¿Filas hoy / 12 meses? | **No verificable en el repo** (no hay datos de prod). `sweepExpireJobs` limita a 20 (`expire-order.ts:39,50`); `pollPendingBinancePayments` limita 20–50 (`binance-poll.ts:30`). |
| **Dinero / auth / datos sensibles** | ¿Saldo, precio, permisos, sesión, datos personales? | **Sí, todo el camino**: precio re-resuelto en TX, totales, FX congelado, stock, idempotencia, email invitado, token de acceso. → riesgo **ALTO**. |
| **Infra** | ¿Migraciones/esquema/arranque? | El cambio **consume** `0004`/`0005` ya migradas, pero publicar la ruta cambia el arranque efectivo (nueva superficie HTTP) y exige rate limit real (hoy in-memory 1 réplica, `rate-limit.ts:15`). |

---

## Inventario 1–11 (con evidencia)

### 1) CARRITO — mock en estado de cliente, sin `variantId`

- Página RSC estática: `src/app/(shop)/carrito/page.tsx:2` importa `cartViewMocks`; elige `filled`/`empty` por `?empty=1` (`page.tsx:26-28`) y pasa props fijas a `CartViewClient` (`page.tsx:54-58`).
- Estado en **`useState` de React**, sin Context/Zustand/localStorage: `src/features/cart-view/components/cart-view-client.tsx:26` (`useState<CartItemModel[]>(initialItems)`), mutadores `:28-42`. No hay persistencia ni hidratación: el server manda el mock y el cliente muta en memoria (se pierde al recargar).
- Modelo de ítem: `data/cart-view.types.ts:6-18` → `{ id, productId, nombre, categoria, varianteNombre, imagenUrl, entregaInstantanea, requiredFieldValue?, cantidad, precioUnitarioCentavos, disponible }`. **No tiene `variantId`** (el id es de carrito), y `precioUnitarioCentavos` es un **precio de display** guardado en el ítem.
- Totales de display en centavos enteros: `src/features/cart-view/lib/cart-totals.ts:29-58` (OOS no suma, fee/promo opcionales).
- **No existe acción “agregar al carrito” en ningún lado**: grep `/carrito|Agregar|añadir|add-to-cart` sólo devuelve enlaces de navegación (`store-header.tsx:148`, `checkout-view-client.tsx:100`). El CTA del PDP no agrega: navega.
- **Dónde se agregaría un ítem desde PDP:** hoy el PDP tiene variante+cantidad+campos (`ProductDetailClient` `:38-42`) y CTA (`purchase-box.tsx:113-122`, `purchase-bottom-bar.tsx:37-44`), pero el CTA es un `<Link>` a `pedidoHref`. Un “Agregar” real necesita estado de carrito (nuevo) + mapeo a `CreateOrderLineInput` (`create-order.ts:50-54`: `variantId`, `quantity`, `inputData`), que **el modelo actual no puede producir**.
- **Riesgos observados:** (a) `localStorage` implicaría hidratación cliente (hoy todo el carrito es RSC + `useState`, sin `useEffect`); (b) persistir `precioUnitarioCentavos` en cliente es display-only y **no autoritativo** — el servidor re-resuelve precio (`create-order.ts:257-263`) y existe `clientQuotedPrices` explícitamente ignorado (`create-order.ts:68-70`); (c) el carrito no tiene tope de cantidad ni validación de `disponible` server-side (sólo `Math.max(1, qty)` en `cart-view-client.tsx:31`).

### 2) CREATE ORDER — existe y es nivel 3, pero no tiene frontera HTTP

- Archivo completo: `src/features/checkout/lib/create-order.ts` (479 líneas). Contrato exacto:
  - **Input** `CreateOrderInput` `:56-71`: `lines[{variantId,quantity,inputData?}]`, `currency`, `methodCode`, `guestEmail?`, `captchaToken?`, `idempotencyKey`, `session: SessionDTO|null`, `correlationId`, `clientIp?`, `deviceFingerprintHeader?`, `clientQuotedTotal?/clientQuotedPrices?` (ignorados).
  - **Output** `CreateOrderResult` `:73-84`: `orderId`, `publicCode`, `accessToken`, `currency`, `total`, `priceAudience`, `fxRateToBob`, `expiresAt`, `status:"pending_payment"`, `startPayment:{ok:true,providerRef}|{ok:false,code}`.
  - **Errores tipados** (`BusinessError`): `VALIDATION_FAILED` (`:162-170`), `INPUT_DATA_INVALID` guest email (`:174-178`), `CAPTCHA_FAILED` vía `CaptchaPort` (`:179-185`), franja antifraude `assertCheckoutAllowed` (`:189-195`), `CURRENCY_METHOD_MISMATCH`/`WALLET_NOT_FOR_GUEST` (`:197-201`), `IDEMPOTENCY_CONFLICT` (`:217-219`), `FX_RATE_MISSING` (`:223`), `VARIANT_UNAVAILABLE` (`:141,150`), `INSUFFICIENT_STOCK` (`stock.ts:52`).
  - **Idempotencia:** scope `checkout.create_order`, TTL 24 h (`idempotency.ts:7-8`); lookup pre-TX (`:212-221`), guardado dentro de la TX (`:404-411`), update post-StartPayment best-effort (`:462-475`).
  - **Turnstile:** sólo guest; el puerto es `CaptchaPort` (`ports.ts:45-51`) y el adaptador real existe (`turnstile/verify.ts:28-72`, falla cerrada sin secret).
  - **Reserva de stock:** `planOwnStockReservations` + `reserveOwnStock` con `FOR UPDATE SKIP LOCKED` (`stock.ts:19-54`), dentro de la misma TX (`create-order.ts:363-381`).
  - **StartPayment post-commit fail-closed:** `:433-459`; un fallo **no** borra el pedido ni finge `paid`.
- **Confirmado: NO existe route handler ni server action que lo invoque.** `find src/app/api` → sólo `cron/pagos-tick`, `internal/jobs/fraud-tick`, `webhooks/binance-pay`. `grep "use server"` → 6 archivos, **todos admin** (`src/features/admin/actions/*.ts`). `grep createOrder(` en `src/` → sólo la definición y `binance.createOrder` (otro símbolo).
- **Qué falta para exponerlo:** route handler (o action) que (1) lea `getSession()`, (2) valide body con Zod (hay `zod@4.6.7` pero **no hay schema de checkout**), (3) aplique `CHECKOUT_RL.createIp` (`rate-limit.ts:38-42`), (4) instancie deps: `getPool()` (`src/lib/db/pool.ts:30`), `createStartPaymentPort({pool})` (`start-payment.ts:23`), `createTurnstileCaptchaPort()` (`turnstile/verify.ts:29`), (5) propague `Idempotency-Key`, `X-Device-Fingerprint`, `x-forwarded-for`, (6) traduzca `BusinessError` con `toProblemResponse` (`problem.ts:52-59`).
- **Validaciones que YA viven adentro:** currency ∈ BOB|USD (`:168-170`), cantidad entera ≥1 (`:254-256`), precio re-resuelto y `price.currency === input.currency` (`:257-263`), matriz método×moneda (`method-matrix.ts:18-31`), guest email + captcha (`:172-185`), FX fail-closed (`fx-freeze.ts`), invariantes `line_total = unit_price × qty` por constraint DB (`0001_baseline.sql:333`).

### 3) START PAYMENT / PAGOS — real por dentro, sin superficie de lectura

- Iniciar pago: `createStartPaymentPort` + `startPaymentInTx` (`start-payment.ts:23-119`). Para `binance_pay` con env completo llama Create Order v3, guarda `provider_ref`/`checkout_url`/`raw_confirmation` (`:78-109`); sin env → `PAYMENT_METHOD_DISABLED` y deshabilita el método (`:54-65`).
- `createPayment` exige `orders.pending_payment`, moneda y `total` del **servidor** (`create-payment.ts:87-101`), calcula `amount_bob` (`:100-106`), inserta `pending` (`:110-140`), ≤1 pago abierto por índice `uq_payments_one_open` (`0005_pagos.sql:13-16`).
- Confirmar: `confirmPayment` → `payments.confirmed` + `orders.paid` + job `order.paid` en la misma TX; wallet escribe `purchase_debit` (`confirm-payment.ts:83-141`).
- Webhook: `POST /api/webhooks/binance-pay` (rate limit + firma + TX, `route.ts:11-63`) → `handleBinancePayWebhook`. Cron: `pagos-tick` (Bearer `CRON_SECRET` timing-safe + expire sweep + poll, `route.ts:22-52`).
- QR BOB: sólo **admin manual** (`ManualQrBobAdapter`, `qr-bob.ts:17-32`; confirmación admin `:39-88`). No hay proveedor real (diferido #1 Pagos).
- **Lo que NO existe para LEER estado de pago desde la UI:** no hay endpoint/DTO de pago ni “estado de mi pago”. `pollOrderByAccessToken` (`order-access.ts:111-116`) es server-lib y **no está expuesto**; el panel cliente no hace fetch (`order-access-panel.tsx:28-36`).
- Estados reales (DDL):
  - `orders.status` ∈ `pending_payment|paid|fulfilling|completed|expired|cancelled` (`0001_baseline.sql:284-285`).
  - `payments.status` ∈ `created|pending|confirmed|failed|expired|mismatch` (`0001_baseline.sql:402-403`).
  - `payment_methods` seed: `binance_pay`, `qr_bob`, `wallet` (`0001_baseline.sql:394-397`).

### 4) PÁGINAS — inventario de mocks línea por línea

- `src/app/(shop)/checkout/page.tsx`
  - Ítems = mock filtrado por disponible: `:24` (`cartViewMocks.filled.items.filter(...)`).
  - Email de sesión = mock: `:45` (`accountMocks.user.email`).
  - **Mock de sesión:** `MOCK_IS_LOGGED_IN = false` (`checkout-view-client.tsx:21`); el “login” es un `useState` (`:44`).
  - Totales inventados/derivados del mock: `checkout-view-client.tsx:48-56` (`computeCartTotals` con promo/fee `null`).
  - Captcha sin verificación real: `GuestTurnstileSlot` sólo setea token local (`:132-136`).
  - **Botón sin backend:** “Continuar con el pago” (`:152`) sólo hace `router.push("/checkout/pago")` (`handleContinueToPayment`, `:68-76`); no llama `createOrder`.
- `src/app/(shop)/checkout/pago/page.tsx`
  - Métodos salen del mock por `currencyLabel` del header: `:31-32` (`methodsForCurrency`); `data/checkout-pago.ts:47-53`.
  - `PaymentMethodStep.handleCheckout` (`payment-method-step.tsx:39-43`): QR navega a `/checkout/pago/qr`; **Binance/wallet no hacen nada** (comentario “viven en el backend”, no hay llamada).
  - **Ids de método divergen del backend:** el mock usa `binance-pay` / `qr-boliviano` / `wallet` (`data/checkout-pago.ts:10,18,32`) pero la matriz real y la DB usan `binance_pay` / `qr_bob` / `wallet` (`method-matrix.ts:8,12-15`; `0001_baseline.sql:394-397`) → el cableado necesita un mapeo de ids.
- `src/app/(shop)/checkout/pago/qr/page.tsx`
  - `amountCentavos` = total del **carrito mock** (`:31`), no de un pago creado.
  - QR = placeholder estático `/placeholders/qr-payment.svg` (`data/checkout-pago.ts:41`); `movementId: "mock-mov-001"` (`:42`).
  - **Countdown ficticio:** `countdownInitialSeconds: 1347` (`data/checkout-pago.ts:45`) → `expiresAt` se arma en el cliente con `Date.now()` (`qr-payment-view.tsx:24-32`) y `setInterval` en browser (`qr-code-display.tsx:38-47`). No viene de `payments.expires_at`.
  - “El sistema detectará tu pago automáticamente” (`payment-details.tsx:48-51`) es copy, sin poll real.
- Resumen de checkout: `checkout-order-summary.tsx:33,41,49` formatea con `formatVariantPrice` (default **USD**).

### 5) PEDIDO — dos caminos: mock por id corto, lib real por token en el path

- `src/app/(shop)/pedido/[id]/page.tsx:62-88`: si `id.length >= 20` lo trata como **token** y llama `getOrderByAccessToken(getPool(), decodeURIComponent(id))` (`:68`); si no, busca mock `getOrderConfirmationById(id)` (`:88`).
- `OrderAccessPanel` (`order-access-panel.tsx`): **poll 5 s es placeholder** — `setInterval` sólo actualiza `updatedAt` local, no hace fetch (`:28-36`, comentario `:31`).
- **`OrderDeliveryViewDTO` NO existe en el código.** Sólo está definido en `specs/entrega-chat/spec.md:164-170` (`{ publicCode, status, items[] }` + `OrderDeliveryItemDTO`). En `src/` no hay `OrderDelivery` (grep sin matches). Lo que existe es `OrderAccessView` (`order-access.ts:15-27`) con `orderId, publicCode, status, currency, total, priceAudience, fxRateToBob, expiresAt, guestEmail, userId, updatedAt` — **sin ítems ni contenido entregado**.
- **Mapeo estado→copy:** sólo para el mock: `order-status.ts:9-40` cubre `pagado_automatico|pagado_manual` (2 estados). **No hay mapeo** para `pending_payment|paid|fulfilling|completed|expired|cancelled`.
- **Headers:** `next.config.ts:1-19` **no tiene** `headers()` y grep del repo no encuentra `no-store`/`no-referrer` (fuera de specs). `specs/entrega-chat/spec.md:228` (AC-S9) y `design.md:572` los exigen vía `headers()` para `/pedido/:path*` → **falta implementarlos**.
- **Origen del token:** es el **path param `[id]`**; no hay `?t=`. Esto **coincide** con `specs/entrega-chat/spec.md:11` (enmienda 2: token en el segmento, verificado en repo). El mock key es `pnx-1001..1003` (`data/order-confirmation.ts:9-88`) y `id.length < 20`.

### 6) RECOVER / CLAIM / LINK — libs existen, sin superficie

- `recoverOrdersByGuestEmail` (`order-access.ts:130-157`): lista hasta 10 por email; “Turnstile + RL viven en el caller” (`:127-128`) — **no hay caller**.
- `claimOrderIssue` (`:162-226`): crea/reutiliza conversación `order_issue` abierta (índice `0004_checkout.sql:56-61`), authz por sesión dueña o email invitado.
- `linkGuestOrderToUser` (`:232-254`): `emailVerified === false` → `EMAIL_NOT_VERIFIED`; `email_verified_at` existe en schema (`0001_baseline.sql:90`) pero **`getSession` no lo expone** (`get-session.ts:17-45`, `types.ts:2`) → link queda bloqueado por diseño.
- Rate limits definidos para recover/poll/claim/link (`rate-limit.ts:43-60`) pero **ninguno aplicado** en una frontera HTTP.

### 7) CTA PDP — bug confirmado: va a `/pedido/{slug}`

- `src/features/product-detail/components/product-detail-client.tsx:60` → `const pedidoHref = \`/pedido/${product.slug}\`;`
- Se pasa a `PurchaseBox` (`:99`) y a `PurchaseBottomBar` (`:119`); ambos renderizan `<Link href={pedidoHref}>Continuar</Link>` (`purchase-box.tsx:114-116`, `purchase-bottom-bar.tsx:37-39`).
- Consecuencia: `slug` tiene longitud < 20 → cae en el camino **mock** de `pedido/[id]/page.tsx:88`; si no hay mock con ese id → `OrderNotFound` (`:89`). **No agrega al carrito ni crea pedido.**
- Contradice `specs/catalogo/spec.md:68,119,212` (“CTA **sin** checkout” / “sin create order”).

### 8) MONEDA — NO hay un formateador único: 5 familias, 2 convenciones

| Formateador | Archivo | Moneda | Consumidores |
|---|---|---|---|
| `formatCents` / `formatMoney` | `src/lib/currency/money.ts:29-35` | **parámetro explícito** (`StoreCurrency`) | `price-slot.tsx`, `format-price.ts`, `format-variant-price.ts`, PDP |
| `formatPrice(Price)` | `src/features/shop-home/lib/format-price.ts:7-11` | `price.currency` + `currencyLabel` del home | `store-header.tsx`, `product-card.tsx` |
| `formatVariantPrice(cents, currency="USD")` | `src/features/product-detail/lib/format-variant-price.ts:7-11` (comentario `:4-6`) | **default USD** | **22 call sites**: carrito, checkout, pago/QR, pedido, admin |
| `formatBs(cents)` | `src/features/account/lib/format-bs.ts:5-14` | **“Bs” hardcodeado** | `store-header.tsx:67` (wallet), `account-wallet.tsx:45`, `account-sidebar.tsx:152` |
| `formatUsdFace(cents)` | `src/features/account/lib/format-usd-face.ts:4-13` | **“$” hardcodeado** (giftcards) | `giftcard-item.tsx:32` |
| `formatUsdtFromBs(cents, tasa)` | `src/features/account/lib/format-usdt.ts:5-21` | “USDT” con tasa mock entera | `account-wallet.tsx:47` |

`Intl.NumberFormat` **no** se usa para dinero (grep sin matches en el camino de venta).

- **Causa raíz de la mezcla:** el default USD de `formatVariantPrice` y su comentario “carrito, checkout y admin siguen en centavos USD de fixture” (`format-variant-price.ts:4-6`). Lo llaman **sin** moneda:
  - carrito: `cart-item.tsx:122,125`, `order-summary.tsx:51,61,70,78`, `cart-bottom-bar.tsx:36`.
  - checkout: `checkout-order-summary.tsx:33,41,49`, `payment-details.tsx:28` (pantalla QR).
  - pedido: `order-info-bar.tsx:71`. admin: `admin-orders-view.tsx:88,215`, etc.
- Mientras el header dice **BOB**: `data/shop-home.ts:16` (`currencyLabel: "BOB"`) y el default global es BOB (`store-currency.ts:5`); el header además muestra el wallet con **Bs** (`store-header.tsx:67`). En `/checkout/pago/qr` el método es **BOB** (`data/checkout-pago.ts:19-38`: `qr-boliviano`/`wallet` con `currencies:["BOB"]`) y el importe se muestra como **USD** (`payment-details.tsx:28`). Esa es la vista donde conviven BOB (método) y USD (importe).
- **Agravante:** `data/cart-view.types.ts:6-18` **no tiene campo `currency`** y `computeCartTotals` trabaja en centavos sin moneda (`cart-totals.ts:29-58`) → el carrito no puede decir en qué moneda está, y `createOrder` exige moneda explícita (`create-order.ts:56-71`).
- El catálogo **sí** usa la moneda del DTO (`formatPrice` → `price.currency`, `format-price.ts:7-11`; `PriceSlot` `price-slot.tsx:34`; `formatVariant` `format-variant-price.ts:17-19`). O sea: **dos convenciones** conviven (moneda explícita vs default USD) sobre implementaciones distintas.

### 9) ERRORES — RFC 9457 completo, catálogo server-side, UI sólo catálogo

- Contrato: `ProblemDetails` (`problem.ts:20-28`), `toProblemDetails`/`toProblemResponse` con `application/problem+json` (`:39-59`), `sanitizePublicText` anti-internals (`:32-36`), `correlationId` (`correlation.ts`). Action shape: `action-error.ts:4-14` + zod (`shapes.ts`).
- Catálogo de códigos real: `src/lib/errors/codes.ts:1-41`; mapa HTTP `:43-86`; títulos `:89-139`.
- **Dónde se mapea a copy de UI:** sólo catálogo/precio (`src/features/product-detail/lib/catalog-error-copy.ts:5-31`: `PRICE_COPY`, `CATALOG_COPY`). No hay catálogo de copy de checkout/pagos en UI.
- **Códigos de checkout/pagos SIN copy propio de UI** (sólo título en `codes.ts`): `IDEMPOTENCY_CONFLICT`, `VARIANT_UNAVAILABLE`, `INSUFFICIENT_STOCK`, `INPUT_DATA_INVALID`, `GUEST_EMAIL_MISMATCH`, `WALLET_NOT_FOR_GUEST`, `CURRENCY_METHOD_MISMATCH`, `CAPTCHA_FAILED`, `EMAIL_NOT_VERIFIED`, `ORDER_NOT_FOUND` (hay copy de producto, no de pedido), `START_PAYMENT_FAILED`, `PAYMENT_METHOD_DISABLED`, `AMOUNT_MISMATCH`, `ORDER_NOT_PAYABLE`, `WALLET_CURRENCY`, `INSUFFICIENT_WALLET`.

### 10) SESIÓN/ROL — dependencia de Acceso (no se propone login)

- API server-side existente: `getSession(deps?)` → `SessionDTO | null` (`src/lib/session/get-session.ts:29-41`); `SessionDTO = { userId, role: 'customer'|'reseller'|'admin' }` (`src/lib/session/types.ts:1-2`); cookie httpOnly `playnex_session` (`cookie.ts:9-12`, `types.ts:8`).
- Patrón de composición rol+moneda por request: `getRequestPriceContext` (`request-price-context.ts:12-15`, `React.cache`).
- **Dependencia declarada:** el storefront consume `getSession()` + rol; **login/registro/verificación de email son dueños de `specs/acceso`** (`specs/acceso/spec.md:71-72,239-241`). No se propone nada de auth acá. El link de pedido invitado queda bloqueado hasta que Acceso exponga verificación (`order-access.ts:229-240`).

### 11) TESTS — backend nivel 3, UI nivel 0–1

- `npm run test:unit` (`package.json`) **no** corre checkout/pagos; checkout/pagos son integración: `npm run test:checkout` (`scripts/run-checkout-tests.mjs`, requiere PG local Docker o happy paths gated) y `npm run test:pagos`.
- `tests/checkout/**` (10 archivos): nivel **3** en la lib — FX pre-TX sin escrituras (`create-order.test.ts:142`), freeze+snapshots+StartPayment fail-closed (`:191`), idempotencia same/different body (`:270`), **concurrencia SKIP LOCKED** (`:329`), expire/no-op paid (`expire-order.test.ts:78`), token A≠B (`order-access.test.ts:82`), Turnstile (`turnstile.test.ts`).
- `tests/pagos/**` (10 archivos): contrato HMAC/RSA y “nunca `totalFee`” (`binance.contract.test.ts:77`), confirm race (`confirm-race.test.ts`), wallet (`wallet-pay.test.ts`), poll sin env (`binance-poll.test.ts:8`), cron auth (`tick-auth.test.ts`).
- **Huecos (nivel actual vs requerido):**
  - Carrito/checkout/QR/pedido **UI**: sin tests (nivel 0). Requerido ≥2 si se les agrega lógica de dinero.
  - **Frontera HTTP nueva** (rate limit, Zod, sesión, idempotency header, Turnstile): nivel 0 hoy porque no existe. Requerido 3 (camino crítico).
  - `formatVariantPrice` (22 callers, sin tests a 3 hops): nivel 0–1. Requerido 2 (display con moneda).
  - `pedido/[id]` real (token + estado): sin tests de page; requerido 3 si muestra datos de pedido.
- **Stryker aplica y ya está configurado:** `stryker.checkout.config.json` muta 7 libs de checkout (break 100) y `stryker.pagos.config.json` muta 4 de pagos (break 90); scripts `mutation:checkout` / `mutation:pagos`. **Ojo:** ninguno muta los orquestadores `create-order.ts` ni `start-payment.ts`; `create-order` se excluyó a propósito (memoria #1720) y su última medición fue **46.67** (memoria #1718).
- **`test:pagos` no está en `npm test`** (`package.json:12-15`: `test` = `test:unit` + `test:integration`, y `test:integration` no incluye pagos) → la suite de dinero puede quedar verde sin correr los tests de pagos si nadie la invoca.

---

## Flujos conectados (contrato de salida)

| Flujo conectado | ¿El cambio lo TOCA? | ¿Test hoy? | Nivel actual / requerido |
|---|---|---|---|
| `createOrder` + stock/idempotencia (`create-order.ts:158`, `stock.ts:19`) | sí (lo cablea) | sí | 3 / 3 (falta test de la frontera) |
| `startPaymentInTx` / `createPayment` / `confirmPayment` (`start-payment.ts:49`) | sí (pago real) | sí | 3 / 3 |
| `getOrderByAccessToken` + `pedido/[id]` (`order-access.ts:62`) | sí (DTO/datos reales) | sí (lib) / no (page) | 2–3 / 3 |
| `recoverOrdersByGuestEmail` (`:130`) | sí (si se expone) | sí (lib) | 2 / 3 (falta RL+Turnstile en el borde) |
| `claimOrderIssue` (`:162`) | sí (si se expone) | sí | 2 / 3 |
| `linkGuestOrderToUser` (`:232`) | sí (si se expone) | sí (EMAIL_NOT_VERIFIED) | 2 / 2 (bloqueado por Acceso) |
| `CartViewClient` + `computeCartTotals` (`cart-view-client.tsx:21`) | sí (carrito real) | **no** | 0–1 / 2 |
| CTA PDP `pedidoHref` (`product-detail-client.tsx:60`) | sí (destino) | **no** | 0 / 2 |
| `formatVariantPrice` (`:9`, 22 callers) | sí (moneda) | **no** | 0–1 / 2 |
| `POST /api/webhooks/binance-pay` (`route.ts`) | no (contrato estable) | sí | 3 / 3 |
| `POST /api/cron/pagos-tick` (`route.ts`) | no (pero comparte estados) | sí | 3 / 3 |

**Candidato #1 a romperse en silencio:** el carrito/checkout UI (toca dinero y no tiene tests) y `formatVariantPrice` (22 consumidores, sin red).

### Deuda abierta que el camino de venta hereda (memoria + código)

| Deuda | Evidencia | Impacto en Storefront |
|---|---|---|
| **D-STOCK-PAID**: pedido `paid` deja `stock_units.status='reserved'` con `reserved_until`; nadie lo pasa a `delivered` ni lo limpia | `releaseStockForOrder` sólo libera `expired\|cancelled` (`stock.ts:61-80`); `confirm-payment.ts` no toca `stock_units` (grep sin matches); `ck_stock_reserved_ttl` exige `reserved_until NOT NULL` (`0001_baseline.sql:374`) | el camino real vende stock que queda reservado hasta fulfillment; si fulfillment no lo consume, el catálogo se agota solo |
| **`payment_methods.currency` = `'USDT'` vs `orders.currency` = `'USD'`** | seed `0001_baseline.sql:395-397` (`binance_pay`,`USDT`); matriz usa `USD` (`method-matrix.ts:12-15`) | falta el mapeo/comparación método↔orden; hoy no se chequea |
| **El cron de pagos expira pedidos** | `pagos-tick/route.ts:5,39-42` importa y ejecuta `sweepExpireJobs` de checkout | Pagos acoplado a Checkout: tocar expiración cambia el tick de pagos |
| **Tests de concurrencia de confirmación / pago tardío post-expire incompletos** | memoria #1725; `confirm-race.test.ts` cubre un caso | el storefront agrega otra fuente de confirmaciones (webhook + poll + QR manual) |
| **Mutación de `create-order` medida en 46.67**, excluida del set | memoria #1718/#1720; `stryker.checkout.config.json` no la incluye | el orquestador que se expone no tiene red de mutación |

---

## Patrón del proyecto detectado (composición real)

- **Ruta (RSC):** `src/app/(shop)/<ruta>/page.tsx` = chrome (`StoreHeader`/`StoreFooter` desde `shopHomeMocks`) + `<Suspense>` + un `*Body` async que lee params/datos. Ejemplos: `carrito/page.tsx:14-66`, `pedido/[id]/page.tsx:24-95`, `productos/[slug]/page.tsx:12-77`.
- **Feature:** `src/features/<dominio>/` con `components/` (client cuando hay interacción), `lib/` (lógica pura + server-only), `data/` cuando aplica. `'use client'` sólo en componentes interactivos (`cart-view-client.tsx:1`, `checkout-view-client.tsx:1`, `qr-payment-view.tsx:1`).
- **Backend:** `route.ts` (Controllers) y `'use server'` actions = borde; libs `server-only` con `PoolClient` y TX explícita (`BEGIN/COMMIT/ROLLBACK`) = casos de uso. **No hay capa `actions/` fuera de admin**; la tienda no tiene borde de escritura todavía.
- **Datos:** acceso por `getPool()` (`src/lib/db/pool.ts:30-36`) + SQL parametrizado; DTOs allowlist (`order-access.ts:29-41`).
- **Sesión:** `getSession()` server-only; componentes server la consumen vía `React.cache` (`request-price-context.ts:12-15`).
- **Errores:** `BusinessError(code)` en libs → `toProblemResponse` en `route.ts` o `toActionError` en actions admin.
- **Mocks:** `data/*.ts` es la fuente única para UI; los tipos viven en `data/*.types.ts`.

---

## Riesgo y complejidad de dominio

**RIESGO: ALTO.**
Justificación: es **camino crítico de dinero** (precio re-resuelto, totales, FX congelado, stock, idempotencia, pago real, token de pedido). Escribe en `orders`/`order_items`/`stock_units`/`payments`/`jobs` (no reversible con revert puro), crea superficie HTTP que hoy no existe, y un error de wiring (precio del cliente, idempotencia ausente, doble submit) se traduce en cobro/stock incorrecto. Aunque el núcleo está testeado nivel 3, **el borde que se va a agregar no lo está**.

- **Complejidad de dominio:** media-alta (estados de pedido/pago, moneda doble, FX, stock con concurrencia, guests vs sesión, idempotencia).
- **Tamaño:** grande (varios archivos, capas, flujos conectados) → pipeline SDD completo.
- **Tipo:** intervención sobre maqueta existente + cableado de libs reales (no greenfield puro).

---

## Contradicciones entre specs y código

1. **`specs/checkout/explore.md:17`** dice “Sin create-order / reserve / expire implementados en `src/` hoy”. **El código existe**: `create-order.ts:158`, `stock.ts:19`, `expire-order.ts:14`, `sweepExpireJobs` (`expire-order.ts:44`). El explore de checkout quedó desactualizado.
2. **`specs/checkout/spec.md:20`** lista `data/checkout.ts` en scope. **No existe**: sólo `data/checkout.types.ts` (y `data/cart-view.ts`, `data/checkout-pago.ts`).
3. **`specs/catalogo/spec.md:68,119,212`** define el PDP con “CTA **sin** checkout” / “sin create order”. **El código renderiza un CTA que navega** a `/pedido/{slug}` (`product-detail-client.tsx:60`, `purchase-box.tsx:114-116`, `purchase-bottom-bar.tsx:37-39`) — ni agrega al carrito ni crea pedido.
4. **`specs/entrega-chat/design.md:572` y `spec.md:228` (AC-S9)** exigen `/pedido/:path*` con `Referrer-Policy: no-referrer` + `Cache-Control: no-store` vía `headers()` de `next.config.ts`. **No existen**: `next.config.ts:1-19` no declara `headers()` y el grep del repo no encuentra esos headers. (El token en el **segmento** sí coincide con la enmienda 2, `spec.md:11`.)
5. **`specs/checkout/tasks.md:42`** marca `[x] /pedido/[token]` como hecho. **Hoy** el panel no hace poll real (`order-access-panel.tsx:28-36`) y faltan los headers de AC-S9; el camino real sólo se activa por longitud ≥20 (`pedido/[id]/page.tsx:62-68`).
6. **`specs/checkout/spec.md:40`** exige “Poll 5s” (Must 5 / AC-A). **El poll es un placeholder**: el `setInterval` no consulta nada (`order-access-panel.tsx:28-36`).
7. **`specs/checkout/spec.md:54,57`** exige Turnstile + RL en recover. **La lib existe** (`order-access.ts:130`, `rate-limit.ts:43-46`) **pero no hay caller**: no hay endpoint/action que aplique Turnstile ni rate limit.

---

## NO VERIFICADO

- Volumen real de pedidos/ítems hoy y a 12 meses (no hay datos de prod en el repo).
- Valor real de `exchange_rates` vigente y si el deploy cumple el requisito de go-live de `0004` (el repo no trae datos).
- Nombres de variables de entorno de Turnstile: el propio código las marca **NO VERIFICADOS** (`turnstile/verify.ts:13`) y no están en `.env.example`.
- Settlement real de Binance Pay: documentado **NO VERIFICADO** (`specs/pagos/design.md:48-54`; `start-payment.ts:105`).
- Credenciales Binance presentes en el deploy actual (el código degrada a `PAYMENT_METHOD_DISABLED` sin ellas).
- Comportamiento de `next` cacheComponents con cookies en producción más allá de lo que declara el repo (no se ejecutó la app).
- Si el usuario real verá `BOB` o `USD`: hoy `shopHomeMocks.currencyLabel` es fijo BOB (`data/shop-home.ts:16`) mientras el precio del catálogo sale de la cookie (`read-currency.ts:5-8`); la UI no lee esa cookie para el label.

---

## Decisiones pendientes del dev (con trade-offs observados)

| # | Decisión | Opción A | Opción B | Lo que muestra el código |
|---|---|---|---|---|
| 1 | **Carrito: dónde vive el estado** | `localStorage` cliente | carrito server (tabla/API + sesión) | Hoy `useState` sobre mock (`cart-view-client.tsx:26`), sin Context/localStorage. A: rápido pero hidratación + precios stale; B: requiere schema/API y resuelve precio server-side. |
| 2 | **Modelo de ítem** | extender `CartItem` con `variantId` | nuevo `CartLine` mapeado a `CreateOrderLineInput` | El tipo actual no tiene `variantId` (`data/cart-view.types.ts:6-18`); `createOrder` exige `variantId` (`create-order.ts:50-54`). |
| 3 | **Superficie de createOrder** | Route Handler `POST /api/orders` | Server Action | El repo usa `route.ts` para webhooks/cron y `'use server'` sólo en admin. El route handler encaja con `toProblemResponse` + headers/idempotency; la action exige `toActionError`. |
| 4 | **CTA del PDP** | navegar a `/carrito` (agregar) | ir a `/checkout` (compra directa) | Hoy va a `/pedido/{slug}` (`product-detail-client.tsx:60`) = mock. Catálogo spec dice “CTA sin checkout”. |
| 5 | **Headers de `/pedido`** | `headers()` en `next.config.ts` (lo que pide entrega-chat) | middleware/proxy | Hoy no hay ninguno (`next.config.ts:1-19`); AC-S9 exige `no-store`+`no-referrer` (`specs/entrega-chat/spec.md:228`). El token en el segmento ya coincide con la spec. |
| 6 | **Moneda en display** | pasar `currency` en cada llamada | cambiar el default de `formatVariantPrice` | Hoy default USD (`format-variant-price.ts:11`) con header BOB (`data/shop-home.ts:16`); 22 callers a migrar. |
| 7 | **Poll de estado** | exponer `pollOrderByAccessToken` por HTTP | `router.refresh()` cada 5 s | Panel actual no fetch (`order-access-panel.tsx:28-36`); spec pide poll 5 s. |
| 8 | **DTO de pedido** | implementar `OrderDeliveryViewDTO` de entrega-chat | extender `OrderAccessView` | `OrderAccessView` no trae ítems (`order-access.ts:15-27`); el DTO con ítems sólo vive en spec (`specs/entrega-chat/spec.md:164-170`). |

---

📚 Referencias cargadas: `constitution-codigo.mdc`, `herramientas-detalle.mdc`, CodeGraph MCP (`codegraph_explore`), Engram (`mem_search`/`mem_get_observation`: #1718, #1720, #1725, #1727, #1688), `specs/checkout` (spec/design/explore/tasks), `specs/pagos` (spec/design), `specs/catalogo` (spec), `specs/acceso` (spec), `specs/cuenta` (spec), `specs/entrega-chat` (spec/design), `specs/admin` (spec), `db/migrations` 0001/0004/0005, `stryker.checkout.config.json`, `stryker.pagos.config.json`, `package.json`.
