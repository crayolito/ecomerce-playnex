# Spec — Storefront (camino de venta real)

> Fuente: `specs/storefront/explore.md` (riesgo **ALTO**, camino crítico de dinero) + decisiones del dev 2026-12-08.
> **Checkpoint DEV: PENDIENTE**. Gate **sin sellar** (`sdd-gate.mjs approve` NO ejecutado en esta sesión).
> Esta feature construye el **borde** de la venta real. El núcleo de dinero ya existe y está probado nivel 3; lo que falta es la superficie HTTP, el carrito real y la UI que consume datos reales.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

## Paths en scope

- `src/app/(shop)/carrito/**`
- `src/app/(shop)/checkout/**`
- `src/app/(shop)/pedido/**`
- `src/app/(shop)/productos/**`
- `src/app/api/orders/**`
- `src/features/cart-view/**`
- `src/features/checkout/**`
- `src/features/payments/**`
- `src/features/order-confirmation/**`
- `src/features/product-detail/**`
- `src/lib/currency/**`
- `src/lib/errors/**`
- `src/proxy.ts`
- `data/cart-view*`
- `data/checkout-pago*`
- `data/order-confirmation*`
- `tests/storefront/**`
- `scripts/run-storefront-tests.mjs`
- `scripts/run-storefront-mutation.mjs`
- `specs/storefront/**`

> `next.config.ts` **no** entra en scope: los headers de `/pedido` y `/api/orders` se emiten desde `src/proxy.ts` (Next 16 renombró `middleware` a `proxy`; verificado en `node_modules/next/dist/docs/01-app/01-getting-started/16-proxy.md:12-14`). El efecto observable es el mismo que pide `specs/entrega-chat` AC-S9; la divergencia textual se registra abajo.
> No hay migración nueva: el carrito vive en el cliente y todas las columnas que la UI necesita ya existen (`orders`, `order_items`, `payments`, `deliveries`).

## Problema

La tienda es una maqueta: carrito en `useState` sobre `data/*.ts`, checkout y QR con totales de fixture y countdown inventado, `/pedido/[id]` con mocks para ids cortos, y el CTA del PDP navega a `/pedido/{slug}`. El backend real (`createOrder`, `startPaymentInTx`, `confirmPayment`, webhook, cron) **no tiene ningún caller en `src/`**: toda la venta está desconectada. Además hay 5 familias de formateadores de moneda y `formatVariantPrice` tiene default `USD`, por lo que la pantalla del QR (método BOB) muestra un importe USD.

Consecuencia: no se puede vender. Y si se cablea mal, el resultado es stock mal reservado, doble pedido por doble submit, o un total que el cliente cree distinto del que se cobra.

## Objetivo

Que un comprador real complete **PDP → carrito → checkout → pago → seguimiento del pedido** contra datos del servidor, con un único formateador de moneda, mapeo completo de errores a copy en español, y sin ninguna fuente de verdad en el cliente (precio, stock, total, estado).

## Decisiones

### D1 — Carrito en el cliente (`localStorage`), servidor autoritativo (decisión del dev, propuesta)

- El carrito vive en el navegador bajo `pnx.cart.v1`, sin tabla ni API de carrito. Guarda por línea: `variantId`, `quantity`, `inputData` y un **snapshot de display** (título, variante, imagen, precio unitario en centavos, moneda).
- El snapshot es **solo display**: se etiqueta como estimado en la UI y **nunca** viaja como precio autoritativo. `createOrder` ya ignora `clientQuotedTotal`/`clientQuotedPrices` (`create-order.ts:68-70`) y re-resuelve precio, stock y FX congelado en la TX.
- **Trade-offs aceptados:** sin carrito multi-dispositivo ni entre sesiones distintas del mismo navegador; sin analítica de abandono server-side (no hay señal de carrito en el backend); sin recuperación de carrito tras borrar datos del sitio; el precio mostrado puede quedar viejo hasta el quote/creación.
- **Reversibilidad:** la UI consume un store con contrato propio (`CartStore`), no `localStorage` directo. Migrar a carrito server-side = reemplazar el adaptador de persistencia y agregar `POST/GET /api/cart` + tabla; las pantallas y el mapeo a `CreateOrderLineInput` no cambian. Costo estimado: 1 migración + 2 endpoints + 1 adaptador. Nada del camino de dinero depende de esta decisión (el servidor ya es la fuente de verdad).
- Carrito **monomoneda**: la moneda se fija al agregar la primera línea. Agregar una línea de otra moneda exige confirmar "vaciar y cambiar de moneda" (evita totales sin sentido y respeta la matriz método×moneda).

### D2 — Superficie de servidor: Route Handlers, no Server Actions

- `POST /api/orders`, `POST /api/orders/quote`, `POST /api/orders/recover`, `GET /api/orders/[token]`, `POST /api/orders/[token]/payment`, `POST /api/orders/[token]/claim`, `POST /api/orders/[token]/link`.
- Motivo: el repo ya usa `route.ts` para bordes con `PoolClient` + `toProblemResponse` (webhooks/cron), tiene contrato de error RFC 9457 listo y necesita headers propios (`Idempotency-Key`, `Cache-Control: no-store`, `Retry-After`). Las Server Actions obligarían a otro contrato de error (`toActionError`) y no expresan headers de transporte.
- Todos `runtime = "nodejs"` (usan `pg`), `dynamic = "force-dynamic"`, respuesta `Cache-Control: no-store`.

### D3 — `createOrder` se dispara al confirmar método en `/checkout/pago`, no en `/checkout`

- `/checkout` es revisión + cotización del servidor (lectura pura). `/checkout/pago` elige método, pide email invitado + Turnstile y crea el pedido. Evita pedidos huérfanos si el usuario nunca elige método (y los que abandona pagan expiran por TTL).
- El total que el usuario ve antes de pagar es el **del servidor**: el quote resuelve con `resolveUnitPrice` + `loadLatestUsdToBobRate` y no escribe nada. La creación vuelve a resolver (nunca confía en el quote).

### D4 — Lectura de pedido: un solo endpoint de estado

- `GET /api/orders/[token]` devuelve `{ order, payment, items }` con allowlist. Sirve al poll de 5 s, a la pantalla QR y a `/pedido/[token]`; menos superficie = menos lugares donde filtrar datos internos.
- Los ítems siguen el contrato `OrderDeliveryViewDTO` de `specs/entrega-chat` (`publicCode`, `status`, `items[]` con `fulfillmentStatus` y `content`). `content` es `null` hasta que Entrega implemente el descifrado de `deliveries.content_enc` (no existe en `src/`).

### D5 — Token en el segmento, headers por `proxy.ts`

- Token opaco en el path, nunca en query (`/pedido/[token]`, `/checkout/pago/[token]`, `/checkout/pago/[token]/qr`). Coincide con la enmienda 2 de `specs/entrega-chat`.
- `src/proxy.ts` matchea `/pedido/:path*` y `/api/orders/:path*` y emite `Referrer-Policy: no-referrer` + `Cache-Control: no-store`.

### D6 — Moneda: un solo formateador, sin default

- Fuente única: `src/lib/currency/money.ts` (`formatMoney`, `formatCents`). Se elimina el default `USD` de `formatVariantPrice` (la moneda pasa a ser obligatoria) y las pantallas de venta dejan de usar `formatBs`/`formatUsdFace`/`formatUsdtFromBs`.
- El precio de giftcard en USD es cara del producto, no moneda de venta: queda como está y se declara fuera del camino de venta.

### D7 — Idempotencia y Turnstile en el borde

- `Idempotency-Key` obligatorio (header). La clave se genera por intento de compra y se reutiliza en reintentos; si el carrito cambia, se genera nueva. Scope/TTL ya existen (`idempotency.ts:7-8`, 24 h).
- Turnstile solo para invitado (create + recover), falla cerrada, según `specs/checkout/spec.md:40,44,79-80`.

### D8 — `link` falla cerrado hasta que Acceso exponga verificación

- `SessionDTO` no tiene `emailVerified` (`src/lib/session/types.ts:1-2`). El endpoint existe y responde `403 EMAIL_NOT_VERIFIED` hasta que Acceso exponga el flag. No se implementa verificación acá.

## MoSCoW

### Must

1. Carrito cliente con `variantId`/`quantity`/`inputData`/moneda, persistente y versionado, hidratación sin mismatch.
2. `POST /api/orders/quote` de solo lectura (precio/stock/FX del servidor, sin escrituras).
3. `POST /api/orders` con body validado, `Idempotency-Key`, Turnstile guest, rate limit y mapeo RFC 9457.
4. `POST /api/orders/[token]/payment` (iniciar/reintentar pago; devuelve el pago abierto si ya existe).
5. `/checkout` real (sin mocks de sesión, email ni totales) y `/checkout/pago/[token]` + `/checkout/pago/[token]/qr` con datos de `payments`.
6. `/pedido/[token]` real: 6 estados → copy español, ítems según `OrderDeliveryViewDTO`, poll 5 s, 404 genérica.
7. Headers `no-store`/`no-referrer` en `/pedido` y `/api/orders`.
8. `POST /api/orders/recover` (Turnstile + 5/h) y `POST /api/orders/[token]/claim`.
9. CTA del PDP: agrega al carrito y navega a `/carrito`; `/pedido/{slug}` deja de existir como destino.
10. Un solo formateador de moneda; moneda obligatoria en el camino de venta.
11. Catálogo de copy en español para **todos** los códigos de checkout/pagos.
12. Mapeo de ids de método de UI (`binance-pay`, `qr-boliviano`, `wallet`) a los reales (`binance_pay`, `qr_bob`, `wallet`).
13. Testing nivel 3 del borde nuevo + nivel 2 de las piezas puras; mutation acotada.

### Should

1. `POST /api/orders/[token]/link` (fail-closed `EMAIL_NOT_VERIFIED`).
2. Página `/pedido/recuperar` que use `recover` (Turnstile) y liste los últimos 10.
3. Badge de cantidad en el header y contador de líneas en `/carrito`.
4. Vaciar carrito desde `/carrito` y desde el resumen del pedido confirmado.

### Could

1. Merge de carrito anónimo al iniciar sesión (mismo navegador).
2. Cambio de método de pago después de crear el pedido (requiere expirar el pago abierto).
3. Revalidación de stock por línea en `/carrito` (hoy el stock se valida recién en create/quote).

### Won't (esta feature)

1. Login, registro, verificación de email → dueño `specs/acceso`.
2. Carrito multi-dispositivo / multi-sesión y analítica de abandono server-side (consecuencia de D1).
3. Tabla de carrito en la base.
4. Proveedor QR automático / confirmación automática de QR BOB (Pagos v1 es manual por admin).
5. Checkout hosteado de terceros, cupones, PayPal.
6. Rate limit distribuido (multi-réplica): sigue in-memory 1 réplica.
7. i18n: copy solo en español.
8. Descifrado de contenido de entrega (`deliveries.content_enc`) → dueño `specs/entrega-chat`.

## Dependencias

| Dueño | Qué aporta / bloquea | Evidencia |
|---|---|---|
| **Acceso** | `getSession()` → `SessionDTO { userId, role }`. **No** aporta `emailVerified` todavía → `link` bloqueado. Login/registro fuera de esta feature. | `src/lib/session/get-session.ts:29-41`, `types.ts:1-2`; `specs/acceso/spec.md` |
| **Pagos** | `StartPaymentPort` real, `payments` (estados, `expires_at`, `qr_payload`, `checkout_url`), `confirmPayment`, QR BOB **manual**. Esta feature **no** implementa proveedores. | `src/features/payments/lib/start-payment.ts:49`, `create-payment.ts:110-140`, `qr-bob.ts:17-32` |
| **Entrega** | Contrato `OrderDeliveryViewDTO` + descifrado de `deliveries.content_enc` (no existe en `src/`). Sin esto, `content: null`. | `specs/entrega-chat/spec.md:164-170` |
| **Catálogo** | `resolveUnitPrice` (`ResolvedUnitPrice`), FX USD→BOB, disponibilidad de variante. | `src/features/product-detail/lib/price-resolver.ts`, `price-fx.ts` |
| **Antifraude** | `assertCheckoutAllowed` ya invocado por `createOrder`; esta feature no cambia umbrales. | `create-order.ts:189-195` |
| **Admin** | Confirma QR BOB manual (`adminConfirmQrBobPayment`) y atiende la cola de reembolsos. | `qr-bob.ts:39-88` |

## Criterios de aceptación

| ID | Criterio verificable |
|---|---|
| **AC-SF-01** | Agregar una línea desde el PDP y recargar conserva la línea (mismo `variantId`, `quantity`, `inputData`, moneda). Evidencia: test del store con `Storage` fake + verificación manual. |
| **AC-SF-02** | Payload inválido, `version` desconocida o `localStorage` inaccesible → carrito vacío, sin excepción ni crash de render. Evidencia: tests de `readCartState`. |
| **AC-SF-03** | El precio del carrito se rotula como estimado y no viaja como autoritativo: `POST /api/orders` con `clientQuotedTotal` manipulado devuelve el total del servidor y la fila `orders.total` no cambia. Evidencia: test de integración + aserción en DB. |
| **AC-SF-04** | La hidratación no produce mismatch: el primer render no lee `localStorage` y no hay warning de hydration en consola. Evidencia: test del hook (estado inicial `null` → hidratado) y smoke en navegador. |
| **AC-SF-05** | `POST /api/orders/quote` **no escribe**: `orders`, `order_items`, `stock_units`, `payments` e `idempotency_keys` tienen el mismo conteo antes y después. Devuelve total del servidor. |
| **AC-SF-06** | Sin tasa USD→BOB vigente, `quote` y `create` responden `503 FX_RATE_MISSING` y **cero** escrituras. Evidencia: test con `exchange_rates` vacío (ya cubierto en `create-order.test.ts:142`; el quote repite el invariante). |
| **AC-SF-07** | `POST /api/orders` exige `Idempotency-Key`: sin header → `422 VALIDATION_FAILED`; con key → `201 { data: CreateOrderResult }` y `Cache-Control: no-store`. |
| **AC-SF-08** | Idempotencia: mismo key + mismo body → **mismo** `orderId`/`publicCode` y una sola fila en `orders`; mismo key + body distinto → `409 IDEMPOTENCY_CONFLICT`; 5 requests concurrentes con el mismo key → 1 orden. Evidencia: test de concurrencia sobre PG real. |
| **AC-SF-09** | Invitado sin token Turnstile (o token rechazado) → `422 CAPTCHA_FAILED` y cero filas. Con sesión no se exige captcha. |
| **AC-SF-10** | Rate limit: el request 11 de create en la ventana → `429 RATE_LIMITED` con `Retry-After`; recover 6/h → `429`. Evidencia: tests con reloj/ventana controlados y `__resetCheckoutRateLimits`. |
| **AC-SF-11** | Matriz método×moneda en el borde: BOB + `binance_pay` → `422 CURRENCY_METHOD_MISMATCH`; invitado + `wallet` → `422 WALLET_NOT_FOR_GUEST`; ids de UI mapeados a `binance_pay`/`qr_bob`/`wallet`. |
| **AC-SF-12** | `POST /api/orders/[token]/payment` con pago abierto devuelve el **mismo** `paymentId` y no crea otro; sin pago, crea uno. `qr_bob` persiste `payments.qr_payload` y `provider_ref='manual-qr:<paymentId>'`. Método deshabilitado → `422 PAYMENT_METHOD_DISABLED` y la orden sigue `pending_payment`. |
| **AC-SF-13** | `/checkout/pago/[token]/qr` muestra monto, método y vencimiento **de `payments`** (cero constantes): el countdown se calcula desde `expires_at` con reloj inyectado; la lógica pura no usa `Date.now()`. Al vencer muestra "el pago expiró", nunca "detectaremos tu pago". |
| **AC-SF-14** | `/pedido/[token]` consulta `GET /api/orders/[token]` cada 5 s y actualiza el copy al cambiar `orders.status`. Evidencia: test del componente con `fetch` fake. |
| **AC-SF-15** | Token desconocido/malformado → `404 ORDER_NOT_FOUND` genérica, sin distinguir "no existe" de "hash no verifica". Nunca se renderiza un pedido mock por longitud del segmento. |
| **AC-SF-16** | Mapeo estado→copy cubre los 6 estados (`pending_payment`, `paid`, `fulfilling`, `completed`, `expired`, `cancelled`) y un fallback explícito; test recorre el enum y falla si falta copy. |
| **AC-SF-17** | El DTO de `items` respeta la allowlist: no expone `cost_*`, `failure_reason`, `access_token_hash`, `guest_whatsapp`, `payload_enc`, `content_enc` ni ids de `stock_units`. `content` es `null` mientras Entrega no descifre. Evidencia: contract test del shape. |
| **AC-SF-18** | `/pedido/:path*` y `/api/orders/:path*` responden con `Referrer-Policy: no-referrer` y `Cache-Control: no-store`. Evidencia: test HTTP de headers. |
| **AC-SF-19** | `POST /api/orders/recover` con Turnstile + 5/h: email inexistente → `200` con lista vacía (nunca revela existencia); email existente → hasta 10 pedidos. |
| **AC-SF-20** | Claim: sesión dueña → `conversationId` (idempotente, reutiliza la abierta); usuario B sobre pedido de A → `404 ORDER_NOT_FOUND` sin datos del pedido; invitado con email incorrecto → idem. |
| **AC-SF-21** | Link: sin sesión → `401 UNAUTHENTICATED`; con sesión sin `emailVerified` → `403 EMAIL_NOT_VERIFIED` (fail-closed). |
| **AC-SF-22** | CTA del PDP: click agrega la línea (con `variantId`, cantidad e `inputData` de los campos requeridos) y navega a `/carrito`; ningún flujo navega a `/pedido/{slug}`. |
| **AC-SF-23** | Moneda: `formatVariantPrice` exige moneda (sin default); carrito/checkout/pago/pedido usan solo `src/lib/currency/money.ts`; grep de `formatBs|formatUsdFace|formatUsdtFromBs` en esas vistas = 0; QR BOB muestra Bs y Binance muestra USD, cada uno con la moneda del pedido. |
| **AC-SF-24** | Catálogo de errores: los 19 códigos de la tabla de abajo tienen copy en español; un test recorre la lista y falla si falta; la UI nunca muestra `detail` crudo del servidor. |
| **AC-SF-25** | Accesibilidad: labels reales en todos los inputs, errores asociados por `aria-describedby`, foco visible, flujo completo por teclado, touch targets ≥24 px, contraste AA. Evidencia: revisión + smoke de teclado. |
| **AC-SF-26** | `npm run test:storefront` verde (unit + PG), `npx tsc --noEmit`, `npm run lint` y `npm run sdd:arch` limpios. |
| **AC-SF-27** | Mutation acotada a los módulos puros nuevos: 0 sobrevivientes reales; equivalentes documentados; break 100. |

## Contrato de errores (copy en español)

Fuente de códigos: `src/lib/errors/codes.ts:1-41`; HTTP: `ERROR_HTTP_STATUS` (`:43-86`). Copy nuevo en `src/features/checkout/lib/checkout-error-copy.ts`, mismo patrón que `catalog-error-copy.ts`.

| Código | HTTP | Copy (título / acción) |
|---|---|---|
| `VALIDATION_FAILED` | 422 | "Revisá los datos" / marcar el campo inválido |
| `INPUT_DATA_INVALID` | 422 | "Faltan datos de este producto" / volver al carrito |
| `INPUT_SCHEMA_INVALID` | 422 | "Formato de datos inválido" |
| `CAPTCHA_FAILED` | 422 | "No pudimos verificar que sos humano" / reintentar el captcha |
| `CURRENCY_METHOD_MISMATCH` | 422 | "Ese método no sirve para esta moneda" / elegir otro |
| `WALLET_NOT_FOR_GUEST` | 422 | "La billetera requiere cuenta" / iniciar sesión o elegir otro método |
| `IDEMPOTENCY_CONFLICT` | 409 | "Ese intento ya se usó con otro carrito" / recargar el checkout |
| `VARIANT_UNAVAILABLE` | 409 | "Un producto ya no está disponible" / quitarlo del carrito |
| `INSUFFICIENT_STOCK` | 409 | "No hay stock suficiente" / ajustar cantidad |
| `GUEST_EMAIL_MISMATCH` | 422 | "El email no coincide con el del pedido" |
| `EMAIL_NOT_VERIFIED` | 403 | "Verificá tu email para vincular el pedido" |
| `ORDER_NOT_FOUND` | 404 | "No encontramos ese pedido" / revisar el enlace |
| `ORDER_NOT_PAYABLE` | 409 | "Este pedido ya no admite pago" |
| `START_PAYMENT_FAILED` | 502 | "No pudimos iniciar el pago" / reintentar |
| `PAYMENT_METHOD_DISABLED` | 422 | "Ese método no está disponible ahora" / elegir otro |
| `AMOUNT_MISMATCH` | 422 | "El monto cambió" / volver al resumen |
| `WALLET_CURRENCY` | 422 | "La billetera opera solo en bolivianos" |
| `INSUFFICIENT_WALLET` | 409 | "Saldo insuficiente en tu billetera" |
| `FX_RATE_MISSING` | 503 | "No hay tipo de cambio disponible" / avisar (falla del servidor) |
| `VARIANT_PRICE_INCOMPLETE` | 422 | "Este producto no tiene precio publicado" |
| `PRICE_CURRENCY_INVALID` | 422 | "Moneda no soportada" |
| `RATE_LIMITED` | 429 | "Demasiados intentos" / esperar `Retry-After` |

## Testing (escala de 3 niveles — fuente única)

### Nivel 3 — camino crítico (borde HTTP de dinero)

- `tests/storefront/api-orders.test.ts` (PG real, Docker local): create happy path; ignora precios del cliente; `FX_RATE_MISSING` sin escrituras; `IDEMPOTENCY_CONFLICT`; captcha faltante; matriz método×moneda; wallet invitado; rate limit 429; headers no-store; token A ≠ token B (404, sin datos).
- **Concurrencia (segundo eje):** 5 `POST /api/orders` en paralelo con el mismo `Idempotency-Key` → 1 orden; 2 compradores sobre la última unidad → 1 reserva y 1 `INSUFFICIENT_STOCK` (ya cubierto a nivel lib; se repite en el borde).
- **Contrato (segundo eje):** el route handler y el cliente de la UI comparten **el mismo** schema Zod (`src/features/checkout/lib/contract.ts`); un contract test valida request/response contra ese artefacto único, no contra dos mocks.
- **Tiempo (segundo eje):** countdown y expiración con `nowMs` inyectado; cero `Date.now()` en módulos puros.
- **Recovery de fallo parcial:** `startPayment` falla → el pedido existe en `pending_payment`, `startPayment.ok=false` y **no** hay `paid`; reintento con `POST .../payment` devuelve un pago usable.
- Seguridad: IDOR (token A/B), BFLA (`link`/`claim` sin rol o sin sesión), mass assignment (body con `total`/`priceAudience`/`role` se ignora), valor manipulado → servidor usa el propio.

### Nivel 2 — flujos con lógica

- Carrito: agregar/quitar/actualizar cantidad, tope, cambio de moneda, versión desconocida, payload corrupto, `localStorage` que lanza.
- Mapeo carrito → `CreateOrderLineInput` (nunca incluye precio).
- Formateador: BOB/USD, montos string decimal, cantidad entera.
- Estado→copy (6 + fallback) y error→copy (22 códigos, test de cobertura total).

### Nivel 1 — presentación

- Panel de pedido: poll con `fetch` fake, cambio de copy, 404, estados vacíos; smoke de teclado.

### Mutation testing

- Config nueva `tests/storefront/stryker.config.json`, script `scripts/run-storefront-mutation.mjs` (mismo patrón que `run-checkout-mutation.mjs`), `break: 100`.
- Set **solo módulos puros**: mapeo carrito↔línea, totales estimados, `format` wrapper, estado→copy, error→copy, helper de countdown. **No** se mutan orquestadores con PG (`create-order`, `start-payment`), igual que Checkout (memoria #1720).
- Sin sobrevivientes reales; equivalentes documentados como en Pagos/catálogo.

## Riesgos y deuda aceptada

| Riesgo / deuda | Impacto | Decisión |
|---|---|---|
| **D-STOCK-PAID** heredada: un pedido `paid` deja `stock_units` en `reserved` con `reserved_until` | El catálogo se agota solo si fulfillment no consume el stock | **Se hereda**, no se arregla acá (dueño: Entrega/Antifraude). Se documenta en `spec.md` y `STATUS.md`. |
| `payment_methods.currency='USDT'` vs `orders.currency='USD'` | Falta comparación método↔orden | Storefront mapea por **código**, no por la columna `currency`; la inconsistencia queda registrada como deuda de Pagos. |
| QR BOB **manual** (admin confirma) | El usuario no ve confirmación automática | Copy explícito: "un administrador va a confirmar tu pago"; sin promesa de detección automática. |
| Rate limit in-memory, 1 réplica | En multi-instancia no limita global | **Won't** en esta feature; se declara. |
| `link` bloqueado por Acceso | Un invitado no puede vincular su pedido | Fail-closed `EMAIL_NOT_VERIFIED`; dependencia declarada. |
| Quote vs create: dos rutas de resolución de precio | Divergencia silenciosa | Ambas llaman las **mismas** funciones (`resolveUnitPrice`, `loadLatestUsdToBobRate`, `totalFromSubtotalCents`); contract test compara quote contra total de create en el mismo carrito. |
| `content` de entrega siempre `null` | La confirmación no muestra credenciales todavía | Dependencia de Entrega; el DTO ya tiene el campo. |

## NO VERIFICADO

- Nombres de variables de entorno de Turnstile: el código las marca NO VERIFICADAS (`turnstile/verify.ts:13`) y no están en `.env.example`.
- Valor vigente de `exchange_rates` en el deploy y cumplimiento del requisito de go-live de `0004`.
- Presencia de credenciales Binance en el entorno real (sin ellas el método queda `PAYMENT_METHOD_DISABLED`).
- Comportamiento exacto de `cacheComponents` + `proxy.ts` con páginas que leen cookies en producción (no se ejecutó la app).
- Volumen real de pedidos/ítems y tasa de abandono (sin datos de prod).
- Si el comprador final verá BOB o USD por defecto: `shopHomeMocks.currencyLabel` es fijo BOB (`data/shop-home.ts:16`) mientras el precio del catálogo sale de la cookie (`read-currency.ts`).

## Contradicciones detectadas (no se editan specs ajenas)

1. `specs/checkout/explore.md:17` dice que no existen `create-order`/`reserve`/`expire`; **existen** (`create-order.ts:158`, `stock.ts:19`, `expire-order.ts:14,44`).
2. `specs/checkout/spec.md:20` lista `data/checkout.ts`, que **no existe** (sí `data/checkout.types.ts`).
3. `specs/catalogo/spec.md:68,119,212` define el PDP "sin checkout"; el código tiene un CTA que navega a `/pedido/{slug}` (`product-detail-client.tsx:60`) — esta spec lo corrige.
4. `specs/entrega-chat/spec.md:228` (AC-S9) exige headers vía `headers()` de `next.config.ts`; esta spec los emite desde `src/proxy.ts` (Next 16). Mismo efecto, distinto archivo → requiere enmienda del dueño.
5. `specs/checkout/tasks.md:42` marca `/pedido/[token]` como hecho; el poll es un `setInterval` sin fetch (`order-access-panel.tsx:28-36`) y faltan los headers.
6. `specs/checkout/spec.md:40` exige "Poll 5s"; hoy es placeholder.
7. `specs/checkout/spec.md:54,57` exige Turnstile + RL en recover; las libs existen pero **ningún caller** las aplica.
8. Forma del test de seguridad de la constitución ("IDOR → 403") vs `order-access.ts:180,186`: el código responde `404 ORDER_NOT_FOUND` a propósito (no filtrar existencia con token opaco). Esta spec **mantiene 404** y lo declara; si el dev prefiere 403, se cambia antes de apply.
9. `specs/checkout/spec.md:30` lista 10 códigos; el catálogo real tiene 22 aplicables al camino de venta. Esta spec cubre los 22.

## Fuera de alcance

- Login, registro, recuperación de contraseña y verificación de email (dueño: `specs/acceso`).
- Proveedores de pago, webhooks, refunds y conciliación (dueño: `specs/pagos`).
- Fulfillment, chat de entrega y descifrado de credenciales (dueño: `specs/entrega-chat`).
- Configuración de admin, umbrales antifraude y cola de reembolsos (dueño: `specs/admin`, `specs/antifraude`).
- Migraciones nuevas: no hay.

---

Checkpoint DEV: **PENDIENTE**.

Aprobado por dev: PENDIENTE

📚 Referencias cargadas: constitution-codigo.mdc, constitution-fases.mdc, frontend-layers.mdc, specs/storefront/explore.md, specs/checkout/spec.md, specs/pagos/spec.md, specs/entrega-chat/spec.md, src/lib/errors/codes.ts, src/features/checkout/lib/{create-order,ports,order-access,rate-limit,method-matrix}.ts, src/features/payments/lib/{start-payment,create-payment,qr-bob}.ts, db/migrations/{0001_baseline,0004_checkout,0005_pagos}.sql, node_modules/next/dist/docs/01-app/01-getting-started/16-proxy.md
