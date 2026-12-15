# checkout-reanudar

Objetivo: reanudación de checkout en móvil (QR BOB), vencimiento efectivo en servidor, "Volver a comprar" y puntero de pedido pendiente; 404 real + headers de privacidad en /pedido.

Origen: specs/checkout-reanudar/spec.md (sello dev 2026-12-14 sha256:1f133bdbc75c), movida a docs/specs-historico/checkout-reanudar/ en la migración SDD→ODD. ACs copiados textuales.

Paths: src/features/checkout/**, src/features/cart-view/**, src/features/order-confirmation/**, src/app/(shop)/pedido/**, src/app/(shop)/checkout/**, src/app/(shop)/carrito/page.tsx, src/app/api/orders/**, src/proxy.ts, tests/storefront/**, tests/checkout/**, tests/pagos/**
Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 291ae5bf
Aprobado por dev: 2026-12-15 sha256:48a765cb970c (sellado por agente; dev dijo: "Apruebo ambos documentos")

## Specs

### Contexto

En Bolivia, pagar con QR BOB obliga a salir a la app del banco y volver; el celular puede recargar o descartar la pestaña. Hoy:
- El poller de `/pedido/[token]` corre cada 5 s y no reacciona a `visibilitychange` ni `pageshow`; la pantalla QR no hace poll ni redirige al confirmarse el pago.
- El servidor devuelve `order.status` crudo: un pedido `pending_payment` con `expires_at` vencido sigue pagable hasta que corre el cron; `startOrderPayment` puede devolver un pago abierto vencido.
- La UI ofrece "Reintentar pago" para pedidos expirados, que con R2 devuelve 409.
- Al crear un pedido se vacía el carrito y se pierde el rastro del pendiente; no hay aviso al volver.
- `/pedido/[token]` inválido devuelve HTTP 200 con UI de 404 (`notFound()` dentro de `<Suspense>` con streaming); faltan headers `noindex`.
- **Hueco de dinero:** Pagos puede confirmar un pago sobre un pedido con `expires_at` vencido si el cron no corrió (marca `paid`), o rechazarlo con `ORDER_NOT_PAYABLE` si ya se expiró y liberó stock, sin conciliación ni registro (R5).

### Decisiones de alcance (ya tomadas)

- **R1** — Tick inmediato de estado en `visibilitychange` (solo al pasar a `visible`) y `pageshow` (incluido `event.persisted`) en `/checkout/pago/[token]/qr` y `/pedido/[token]`, reutilizando `order-status-poller.ts`. En QR, redirigir a `/pedido/[token]` cuando el pago se confirma (`paid`/`fulfilling`/`completed`). Intervalo de poll se mantiene en **5000 ms**.
- **R2** — En el servidor, `pending_payment` con `expires_at <= now` se trata como `expired` al leer aunque el cron no haya corrido; `startOrderPayment` **nunca** devuelve un pago abierto de un pedido vencido y lanza `ORDER_NOT_PAYABLE`; la UI lo muestra con copy claro, no como botón muerto.
- **R3** — Con pedido expirado no hay "Reintentar pago". Botón "Volver a comprar" que repuebla el carrito desde las líneas del pedido (`variantId`, `quantity`, `inputData`); precio y stock se recotizan en servidor; el pedido nuevo pasa por Turnstile y validaciones normales. **No se cambia** el borrado del carrito al crear el pedido.
- **R4** — Puntero al pedido pendiente `{ token, expiresAt, methodCode, guestEmail }` en **`sessionStorage`** (clave `pnx.pending_order.v1`), nunca `localStorage`; se borra al confirmarse, expirar o crear otro pedido; aviso "Tienes un pedido pendiente, continuar" en `/carrito`, `/checkout` y `/checkout/pago` solo si el servidor confirma que sigue `pending_payment`. Nunca persistir token de Turnstile ni datos sensibles.
- **R5** — Auditoría de solo lectura del pago tardío (evidencia en `explore.md`); se declara **deuda BLOQUEANTE para vender con dinero real** y propuesta mínima futura; **no se implementa**. Se documenta `reservation_ttl_minutes` (default efectivo 20, leído en `loadCheckoutSettings`) y se recomienda no cambiarlo.
- **R6** — `/pedido/[token]` inválido devuelve **404 HTTP real** (sin 200 con UI 404); páginas de pedido y QR llevan `noindex` y `no-referrer` (AC medible por headers y test HTTP real).

### Contrato nuevo — `GET /api/orders/[token]/repurchase`

Lectura pura, mismo origen, token-auth. Se define antes del código (triage de contrato).

- **Auth:** opaco de pedido o token de enlace de correo vigente, resuelto con `getOrderByAccessToken` (`order-access.ts:227-253`). Token inválido/revocado/vencido/malformado → `404` con `ORDER_NOT_FOUND` (mismo cuerpo que cualquier otro inexistente; sin filtrar existencia ni email).
- **Rate limit:** bucket propio de lectura en `CHECKOUT_RL` (`repurchaseIp`, 30 req/min por IP, ventana igual a `quoteIp`), `429 RATE_LIMITED` con `Retry-After`; clave de IP con `clientIpKey` + `pruneMap` (nunca IP cruda en logs). Reset en tests vía `__resetCheckoutRateLimits`.
- **Método:** `GET`; sin body; reply `200` JSON:
  - `{ data: { lines: RepurchaseLine[], skippedCount: number } }`
  - `RepurchaseLine` (allowlist exacta): `{ variantId: string, quantity: number, inputData: Record<string, string>, display: { productId: string | null, productTitle: string, variantName: string, imageUrl: string, unitPriceAmount: string } }`.
- **Semántica:**
  - Lee `order_items` del pedido autorizado (solo `variant_id`, `quantity`, `input_data`) y el catálogo **actual** para `display`. No consulta `deliveries` ni contenido entregado.
  - `display.unitPriceAmount` es el precio de lista actual en la moneda efectiva de la tienda (resolvedor de catálogo existente), **no** el snapshot `unit_price`/`line_total` del pedido. `quantity` se emite tal cual la línea (el carrito lo normaliza a `[1,10]`).
  - Filas con `variant_id` inexistente/no resoluble o `input_data` corrupto se omiten y suman a `skippedCount`; nunca rompen el request.
  - Sin escrituras: cero `INSERT`/`UPDATE`/`DELETE`, sin tocar stock, pagos ni pedidos. No crea pedido ni reserva.
  - Respuesta prohibida: `cost`, `cost_currency`, `guest_email`, `access_token_hash`, `deliveries`, `content`, `raw_confirmation`, `idempotency_key`, `payment` payload. Solo allowlist.
  - Headers: `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`; JSON `Content-Type`.
- **UI consumidora:** `RepurchaseButton` (o hook) en `OrderAccessPanel` y `QrPaymentView`: llama endpoint, agrega cada línea con `addLine` del carrito (`cart-store`), si agregó ≥1 navega a `/carrito`; si `skippedCount > 0` o todas omitidas muestra aviso accesible inline (`role="alert"`) sin navegar cuando no agregó nada. Botón deshabilitado mientras carga (no doble click). No envía precios ni stock al servidor.

### Criterios de aceptación

> Sentinels = nombre de archivo/caso que debe existir y pasar en `npm test`. Todo AC es verificable; los ítems marcados `[NO VERIFICADO]` requieren prueba real en apply/verify.

### R1 — Reanudación en móvil

- **AC-R1-1 (poller con eventos):** `startOrderStatusPoll` acepta `doc`/`win` inyectables (default `document`/`window`) y registra listeners `visibilitychange` en `doc` y `pageshow` en `win`. Al disparar `visibilitychange` con `document.visibilityState === "visible"` se ejecuta `tick` inmediato; con `"hidden"` **no**. Al disparar `pageshow` (incluido `event.persisted === true`) se ejecuta `tick` inmediato. Sigue existiendo **un solo** `setInterval` de `ORDER_POLL_INTERVAL_MS === 5000`; `cleanup` quita ambos listeners, cancela el interval y no dispara más ticks.
  - Sentinel: `tests/storefront/order-status-poller.test.ts` → `"tick inmediato en visibilitychange visible y pageshow persisted, sin duplicar interval"`, `"cleanup remueve listeners e interval"`, `"intervalo se mantiene en 5000ms"`.
- **AC-R1-2 (respuestas fuera de orden):** si un tick lento resuelve después de uno más nuevo, la respuesta vieja se descarta (guarda de secuencia o equivalente) y el callback/estado no retrocede. Un error de red no detiene el poll.
  - Sentinel: mismo archivo → `"ignora respuesta obsoleta de tick anterior"`, `"error de red no cancela el poll"`.
- **AC-R1-3 (`/pedido`):** `useOrderStatus` usa el poller extendido (sin lógica duplicada); montado en `/pedido/[token]` dispara tick inmediato al volver la pestaña visible y al `pageshow` persistido. No agrega intervalos extra.
  - Sentinel: `tests/storefront/order-status-poller.test.ts` o `tests/storefront/order-resume.test.ts` → `"useOrderStatus reutiliza poller con eventos de visibilidad"`.
- **AC-R1-4 (QR poll + redirect):** `QrPaymentView` inicia el mismo poller con el token del pedido e intervalo 5000 ms; no hay timers de estado adicionales. Cuando la respuesta confirma el pago (`order.status` en `paid`, `fulfilling`, `completed`) llama `router.replace(`/pedido/${token}`)` exactamente una vez y detiene el poll (idempotente ante ticks/respuestas repetidas); en `pending_payment`/`expired`/`cancelled` o error no redirige. Al confirmar en QR se limpia el puntero R4 si su token coincide.
  - Sentinel: `tests/storefront/qr-resume.test.ts` → `"QR hace tick inmediato al volver visible"`, `"QR redirige a /pedido/[token] una sola vez al confirmarse pago"`, `"QR no redirige si pedido sigue pendiente o expiró"`; `"QrPaymentView usa poller con intervalo 5000"` (estático).
- **AC-R1-5 (dispositivo real):** `[NO VERIFICADO]` el comportamiento de bfcache/timers en un celular físico (QR BOB) no se puede automatizar en este entorno. En apply, smoke manual: cambiar de app y volver refresca estado en ≤1 tick inmediato; recargar QR restaura pantalla; pago confirmado redirige a `/pedido`.

### R2 — Vencimiento efectivo en servidor y `ORDER_NOT_PAYABLE`

- **AC-R2-1 (función pura de estado efectivo):** existe una única función/regla compartida por lectura y arranque de pago: si `status === "pending_payment"` y `expiresAt !== null` y `expiresAt <= now` ⇒ estado efectivo `"expired"`; si `expiresAt > now` o `expiresAt === null` ⇒ `"pending_payment"`; estados no `pending_payment` no cambian. Cubre `<`, `==` y `>`, con `now` inyectable (reloj determinista).
  - Sentinel: `tests/checkout/order-effective-status.test.ts` → `"pending_payment con expires_at == now es expired"`, `"expires_at futuro sigue pending_payment"`, `"estado distinto de pending_payment no se altera"`, `"expires_at null no se considera vencido"`.
- **AC-R2-2 (lectura sin efectos):** `readOrderHeader`, `readOrderState` y `readOrderStateWithDelivery` devuelven estado efectivo `expired` para un `pending_payment` vencido aunque el cron no haya corrido; `GET /api/orders/[token]`, `/pedido/[token]` y `/checkout/pago/[token]/qr` consumen ese estado. La lectura no ejecuta `UPDATE`/`INSERT` ni cambia `orders.status`/stock en DB (se comprueba con espía/consulta posterior en test de integración).
  - Sentinel: `tests/storefront/order-read.test.ts` → `"readOrderState devuelve expired efectivo sin tocar DB"`, `"readOrderHeader devuelve expired efectivo"`; `tests/storefront/qr-page.test.tsx` o `tests/checkout/order-read-effective.test.ts` → `"QR trata pending_payment vencido como expirado"`.
- **AC-R2-3 (`startOrderPayment`):** con pedido `pending_payment` y `expires_at <= now`, `startOrderPayment` lanza `BusinessError(ORDER_NOT_PAYABLE)` (HTTP 409) **antes** de devolver un pago abierto y **sin** crear ni modificar filas de `payments`/`orders`/stock, incluso si existe un pago `created`/`pending`; el chequeo ocurre bajo el lock `FOR UPDATE`. Con `expires_at > now` el comportamiento actual se preserva (devuelve pago abierto o crea uno). Token inválido sigue siendo 404 antes del chequeo.
  - Sentinel: `tests/checkout/order-payment-guard.test.ts` y `tests/storefront/order-payment.test.ts` → `"pedido pending_payment con expires_at vencido lanza ORDER_NOT_PAYABLE y no devuelve pago abierto"`, `"no inserta pago ni modifica orden vencida"`, `"pedido vigente sigue devolviendo pago abierto"`.
- **AC-R2-4 (UI de `ORDER_NOT_PAYABLE`):** tanto `OrderAccessPanel` como `QrPaymentView` usan `checkoutErrorCopy` para errores de reintento y muestran el título/acción de `ORDER_NOT_PAYABLE`; desaparece el texto genérico `"No pudimos reintentar el pago. Probá de nuevo en unos segundos."` para 409. Tras recibir `ORDER_NOT_PAYABLE`, los botones de reintento se ocultan/deshabilitan con copy claro de no pagable (no botón muerto); tras refrescar el estado si es `expired` se muestra "Volver a comprar". Error transitorio (5xx/red) mantiene reintento con copy de error transitorio.
  - Sentinel: `tests/storefront/checkout-error-copy.test.ts` → `"ORDER_NOT_PAYABLE tiene título y acción claros"`; `tests/storefront/order-access-panel-static.test.ts` (o equivalente estático) → `"panel y QR no muestran mensaje genérico para ORDER_NOT_PAYABLE"`, `"botón de reintento se oculta ante ORDER_NOT_PAYABLE"`.
- **AC-R2-5 (no regresión):** tests existentes de lectura/pago/expiración siguen verdes; un pedido `pending_payment` vencido cuyo cron ya lo marcó `expired` da el mismo 409.
  - Sentinel: suites `tests/storefront/order-read.test.ts`, `tests/storefront/order-payment.test.ts`, `tests/checkout/expire-order.test.ts`, `tests/checkout/expire-paid-sweep.test.ts` sin cambios de asserts ni fallos.

### R3 — Pedido expirado: sin reintento, "Volver a comprar"

- **AC-R3-1 (sin "Reintentar pago" en expirado):** en estado efectivo `expired`, `OrderAccessPanel` y `QrPaymentView` **no** renderizan botón ni texto "Reintentar pago"; `RETRYABLE` de `OrderAccessPanel` ya no incluye `expired` (solo `pending_payment`). `order-status-copy.ts` para `expired` ya no promete "Podés reintentar el pago" y explica que el pedido venció y se puede volver a comprar.
  - Sentinel: `tests/storefront/order-expired-ui.test.ts` (estático) → `"OrderAccessPanel no ofrece reintento para expired"`, `"QrPaymentView no ofrece reintento para expired"`; `tests/order-confirmation/order-status-copy.test.ts` o test existente de copy → `"copy expired no promete reintentar pago"`.
- **AC-R3-2 (endpoint de recompra — contrato y seguridad):** `GET /api/orders/[token]/repurchase` cumple el contrato de arriba:
  - `200` con `data.lines[]` cuyos objetos tienen **exactamente** las claves `variantId`, `quantity`, `inputData`, `display{productId,productTitle,variantName,imageUrl,unitPriceAmount}` y `data.skippedCount` entero ≥0; ningún campo prohibido presente (assert de claves).
  - Funciona con token de pedido y con token de enlace de correo vigente; token inválido/revocado/vencido/malformado/largo >256 → `404` cuerpo uniforme `ORDER_NOT_FOUND` (mismo mensaje/estructura que otro inexistente).
  - Es de solo lectura: ningún `INSERT`/`UPDATE`/`DELETE` en prueba de integración y stock sin cambios.
  - Rate limit: request 31 en ventana → `429 RATE_LIMITED` con `Retry-After`; reset con helper de tests.
  - Headers de respuesta: `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`.
  - Las líneas usan precio de catálogo actual (prueba: cambiar precio del producto en DB y ver `display.unitPriceAmount` nuevo, no el snapshot del pedido); productos/variantes no resolubles o `input_data` corrupto se omiten y aumentan `skippedCount` sin 500.
  - Sentinel: `tests/storefront/order-repurchase.test.ts` → `"allowlist exacta de respuesta de recompra"`, `"token inválido devuelve 404 uniforme"`, `"recompra es solo lectura y no toca stock"`, `"recompra rate limit 429"`, `"precio display es actual no snapshot"`, `"filas corruptas se omiten con skippedCount"`, `"headers no-store no-referrer noindex"`.
- **AC-R3-3 (repoblar carrito):** desde una línea de recompra, el cliente la agrega con `addLine` (misma clave `variantId` + `inputData`): carrito vacío queda con las líneas del pedido (cantidad normalizada 1..10); líneas distintas del carrito actual se preservan; misma clave fusiona y clampa a 10; respeta `MAX_LINES=20`. Si se agregó ≥1 línea navega a `/carrito`; si todas se omitieron (`lines: []`/`skippedCount > 0`) muestra aviso accesible inline y no navega; error de red muestra aviso y permite reintentar; durante la petición el botón está deshabilitado.
  - Sentinel: `tests/storefront/repurchase-cart.test.ts` → `"repurchase agrega líneas y navega a /carrito"`, `"repurchase fusiona cantidad y respeta topes"`, `"repurchase sin líneas muestra aviso y no navega"`, `"botón deshabilitado durante recompra"`, `"OrderAccessPanel y QrPaymentView muestran Volver a comprar solo en expired"`.
- **AC-R3-4 (re-cotización y Turnstile no se saltan):** el pedido creado tras recompra usa el flujo normal `quote` + `createOrder`: si el cliente altera `display.unitPriceAmount` o `quantity` en el carrito, el servidor cotiza con precio/stock actuales y rechaza/ajusta según reglas existentes; invitado sin Turnstile válido no crea pedido; el carrito se vacía al crear el pedido como hoy (sin cambio en `checkout-payment-client.tsx` en ese punto).
  - Sentinel: reutilizar verdes `tests/checkout/create-order.test.ts`, `tests/checkout/quote.test.ts`, `tests/storefront/guest-turnstile-*` y agregar en `tests/storefront/repurchase-cart.test.ts` → `"recompra no confía en display del cliente (usa quote/create server)"` (prueba de flujo con carrito manipulado).

### R4 — Puntero de pedido pendiente (sessionStorage) y aviso

- **AC-R4-1 (storage seguro):** existe módulo cliente de puntero (p. ej. `src/features/checkout/lib/pending-order-storage.ts`) con `PENDING_ORDER_STORAGE_KEY = "pnx.pending_order.v1"` que usa **solo `sessionStorage`** (0 referencias a `localStorage` en el módulo; test estático + espía de storage). Persiste exactamente `{ version: 1, token, expiresAt, methodCode, guestEmail }` (guestEmail `string | null`; methodCode allowlist `qr_bob|wallet|binance_pay`; token 1..256; expiresAt ISO válido). Lector valida y devuelve `null` + limpia ante JSON inválido, campos extra? (se reconstruye solo allowlist), token/ método inválidos o `sessionStorage` inaccesible (modo privado/cuota) sin lanzar. Nunca guarda Turnstile/captchaToken, precios, totales, payload QR, líneas del carrito, contenido de entregas ni cookies.
  - Sentinel: `tests/storefront/pending-order-storage.test.ts` → `"escribe solo en sessionStorage con allowlist exacta"`, `"nunca usa localStorage"`, `"descarta pointer inválido o corrupto y limpia"`, `"sessionStorage inaccesible no rompe"`, `"payload no incluye captcha ni datos sensibles"`.
- **AC-R4-2 (escritura al crear pedido):** tras `201` de `POST /api/orders`, `CheckoutPaymentClient` guarda el puntero con `result.accessToken`, `result.expiresAt`, método pagado y email de invitado (solo si invitado); si ya existía un puntero de otro pedido, se sobrescribe (el token viejo desaparece). Si la creación falla no se escribe ni se modifica el puntero existente. No se persiste nada antes del `201`.
  - Sentinel: `tests/storefront/checkout-payment-client-static.test.ts` o helper puro extraído → `"createOrder 201 guarda pointer sessionStorage"`, `"crear nuevo pedido reemplaza pointer anterior"`, `"createOrder fallido no guarda pointer"`.
- **AC-R4-3 (borrado):** el puntero se borra cuando: (a) el servidor informa estado confirmado (`paid`/`fulfilling`/`completed`), (b) estado efectivo `expired` o `cancelled`, (c) `GET /api/orders/[token]` responde 404 u otro estado no pendiente, (d) el puntero es inválido. En estado `pending_payment` **se conserva**. Error de red/5xx/429 al verificar **conserva** el puntero pero **no** muestra el aviso. Observar el estado del pedido X solo borra si `pointer.token === X` (no pisa el puntero de otro pedido). El redirect de QR al confirmar también limpia.
  - Sentinel: `tests/storefront/pending-order-storage.test.ts` → `"borra pointer en paid expired cancelled y 404"`, `"conserva pointer en pending_payment"`, `"error de red conserva pero no confirma"`, `"estado de otro token no borra pointer"`.
- **AC-R4-4 (aviso en carrito/checkout):** en `/carrito`, `/checkout` y `/checkout/pago` (incluidas ramas de carrito vacío), si hay puntero y el servidor confirma `pending_payment`, se muestra aviso accesible (`role="status"`/`aria-live="polite"`) con texto visible `"Tienes un pedido pendiente, continuar"` enlazando a `/pedido/[token]`; no se muestra antes de la confirmación ni en error/estado distinto. Se lee después de montar (sin render SSR del puntero ⇒ sin mismatch de hidratación). El DOM no incluye `guestEmail` ni precios. Touch target ≥44 px/clases existentes (`min-h-11`).
  - Sentinel: `tests/storefront/pending-order-banner.test.ts` → `"banner aparece en carrito checkout y pago si server confirma pending"`, `"banner ausente mientras verifica o si error/404/expired"`, `"banner visible con carrito vacío y enlaza /pedido/[token]"`, `"banner no renderiza email ni precios"`, `"banner tiene copy exacto y role status"`.
- **AC-R4-5 (solo sesión):** el puntero sobrevive recarga de la misma pestaña pero no se comparte con una pestaña nueva/ventana nueva (prueba con storage inyectado / abstracción, sin tocar `localStorage`). Al cerrar sesión de pestaña desaparece.
  - Sentinel: `tests/storefront/pending-order-storage.test.ts` → `"pointer vive por pestaña y no cruza a nueva sesión"`.

### R5 — Pago tardío y TTL (documentación + deuda)

- **AC-R5-1 (auditoría con evidencia):** `explore.md` documenta con archivo:línea qué hacen hoy `confirmPayment`, `expireOrder`, `releaseStockForOrder`, `adminConfirmQrBobPayment`, `applyBinanceQueryToPayment`, cola admin de QR y tests, incluyendo: (a) con cron sin correr y `expires_at` vencido `confirmPayment` acepta y marca `paid` sin verificar `expires_at`; (b) tras `expireOrder` rechaza con `ORDER_NOT_PAYABLE`, deja pago abierto y no hay conciliación ni audit; (c) `specs/pagos/spec.md:61` declara precondición no expirado no implementada; (d) la cola admin no filtra estado/vencimiento y confirmar falla 409.
  - Sentinel: revisión de `specs/checkout-reanudar/explore.md` (secciones R5) + test/chequeo de que no hay cambios en `src/features/payments/**` ni `src/features/admin/**` en la apply de esta feature (`git diff --name-only` no incluye esas rutas).
- **AC-R5-2 (deuda bloqueante registrada):** `spec.md` declara **`D-LATE-PAYMENT` — BLOQUEANTE para vender con dinero real**, con el hueco A y B descritos y la propuesta mínima a implementar en spec separada (persistir evidencia del intento tardío sin transicionar `orders`, marcar pedido para atención, cola admin de pagos no conciliables y runbook de devolución/recompra). Esta feature **no** implementa esa conciliación ni modifica `confirmPayment`; el AC de cierre es que la deuda quede explícita y que no haya cambios de Pagos/Admin en el diff.
- **AC-R5-3 (TTL):** se documenta `reservation_ttl_minutes`: default de tabla 15 (`0001_baseline.sql:117`), default efectivo **20** tras backfill de `0019_proveedores_admin.sql:133-136`, leído en `loadCheckoutSettings` (`create-order.ts:124-140`) y usado en `createOrder` (`:253-258`); valor real de producción marcado `[NO VERIFICADO]`. Recomendación: mantener 20 (configurable por `store_settings` sin deploy) y no cambiarlo en esta feature. Test existente `tests/checkout/create-order.test.ts` (AC-PRECIOS-4, `:279-310`) sigue verde sin tocar la constante.
- **AC-R5-4 (logs de duplicados, fuera de alcance):** `[NO VERIFICADO]` — no se revisan logs de producción (prohibido tocar Dokploy/VPS/pg-prod en este ciclo); queda como pregunta abierta operativa, no como requisito de este spec.

### R6 — 404 HTTP real y headers `noindex` / `no-referrer`

- **AC-R6-1 (404 real):** `GET /pedido/[token]` con token inválido/malformado/revocado/vencido (incluido token de correo vencido) responde **HTTP 404** real con la UI de `order-not-found` y `notFound()` se ejecuta antes de cualquier boundary `<Suspense>` que inicie streaming; token válido responde 200. No se puede devolver 200 con UI 404.
  - Sentinel: `tests/storefront/order-http-status.test.ts` (integración HTTP contra servidor Next real en verify) → `"token inválido devuelve HTTP 404 real"`, `"token válido devuelve HTTP 200"`, `"404 de pedido conserva UI order-not-found"`; más test unitario/estático de la página asegurando que la validación no queda dentro de `PedidoBody` bajo `<Suspense>`.
  - `[NO VERIFICADO]` hasta correr el test HTTP real en apply (la doc de Next streaming.md:613-648 predice el comportamiento; `next.config.ts:9-16` no habilita `cacheComponents`). Si en el futuro se habilita Cache Components, el mecanismo de 404 request-time deberá revisarse (doc streaming.md:673-675).
- **AC-R6-2 (headers de indexación/referrer):** respuestas de `/pedido/**` (200 y 404) y `/checkout/pago/**` incluyen `Cache-Control: no-store`, `Referrer-Policy: no-referrer` y `X-Robots-Tag: noindex`; no hay otro header que los pise/duplique de forma contradictoria. `proxy.ts` sigue aplicando en `config.matcher` para ambos prefijos y los tests unitarios de proxy verifican los tres headers.
  - Sentinel: `tests/storefront/headers.test.ts` extendido → `"/pedido setea no-store no-referrer y X-Robots-Tag noindex"`, `"/checkout/pago setea no-store no-referrer y X-Robots-Tag noindex"`; `tests/storefront/order-http-status.test.ts` → `"200 y 404 de pedido llevan X-Robots-Tag noindex y no-referrer"`; `"QR lleva no-store no-referrer noindex"`.
  - `[NO VERIFICADO]` el header final detrás de proxy/Traefik en producción (no se accede a VPS en este ciclo); el apply verifica en servidor Next local real y smoke por HTTP.
- **AC-R6-3 (no filtrar existencia):** todas las variantes de token inválido devuelven el mismo status 404, misma UI y headers; no se agrega información de existencia ni email en la respuesta; no se rompe el acceso con token válido a códigos entregados existente.
  - Sentinel: `tests/storefront/order-http-status.test.ts` → `"tokens inválidos distintos tienen 404 uniforme"`, y suites de `order-access`/`get-order-delivery-view` existentes sin cambios de asserts.

### Criterios transversales de la implementación (apply)

- **AC-GEN-1 — Calidad:** `npm run typecheck`, lint, tests tocados y `npm run test:coverage` verdes; sin `any` ni casts para silenciar tipos; sin `setTimeout`/retry para esconder carreras (R1 y R2 resueltos con estado/guardas/locks, no con esperas).
- **AC-GEN-2 — Seguridad:** validación en frontera del input de endpoint (token, rate limit) y del puntero (storage corrupto), autorización por token en cada lectura, allowlist en repuesta de recompra, sin secretos en logs (IP hasheada), `ORDER_NOT_FOUND` uniforme, sin CORS nuevo.
- **AC-GEN-3 — Tests y mutación:** tests nuevos con determinismo (reloj/storages/eventos inyectables); los módulos puros nuevos (estado efectivo, storage pointer, helpers de recompra/poller) quedan cubiertos por la suite de mutation correspondiente del proyecto sin bajar umbrales ni borrar `Stryker disable` existentes. Los tests de integración usan `playnex_specreanudar_test` y no dejan schema.sql modificado (si una suite lo modifica, se restaura con `git show HEAD:<ruta> > <ruta>` y se reporta).
- **AC-GEN-4 — Alcance:** diff de apply limitado a los paths en scope; sin cambios en `src/features/payments/**`, `src/features/admin/**`, `src/features/entrega/**`, migraciones ni `checkout-payment-client.tsx` fuera de lo necesario para R4 (y aplicado después de integrar `checkout-turnstile`).

### Deuda técnica y bloqueo

- **D-LATE-PAYMENT — BLOQUEANTE para vender con dinero real.** No se implementa en este ciclo (R5 solo explora). Resumen: (A) pago confirmado con `expires_at` vencido y cron sin correr ⇒ se marca `paid` sin marca de tardío; con R2 la UI ya muestra expirado y ofrece recomprar antes del cron ⇒ riesgo de doble pedido/doble débito; (B) pago tardío tras `expireOrder` ⇒ `ORDER_NOT_PAYABLE`, pago abierto sin conciliación, stock liberado/revendible y cola admin que falla 409 sin audit. Mitigación mínima futura (spec separada): persistir evidencia del intento tardío, estado/cola admin de no conciliables y runbook de devolución/recompra. **Hasta resolverlo, no habilitar ventas con dinero real** (decisión de negocio; este spec no bloquea el desarrollo de la reanudación móvil, sí el go-live de dinero real).
- **D-REPURCHASE-READER:** `specs/entrega-chat/spec.md` AC-E18 describe su lector como "el único que consulta `order_items`+`deliveries`"; el nuevo lector de recompra consulta solo `order_items` + catálogo y no `deliveries`. Enmendar cuando se integre (tabla siguiente).
- **D-IDEMPOTENCY:** persistir Idempotency-Key entre sesiones queda fuera de alcance (Turnstile de un solo uso validado antes de idempotencia en `create-order.ts:196-207` vs `:225-242`; reordenar cambia la frontera de seguridad y el flujo; logs de duplicados `[NO VERIFICADO]`).
- **D-RESEND-EMAIL:** "reenviar enlace" en `/pedido/recuperar` queda fuera de alcance hasta cerrar SPF/DKIM/DMARC (dependencias de entregabilidad; `specs/plantillas-correo/verify.md:55` AC-EM-22).
- **D-CART-CLEAR:** no vaciar el carrito hasta el pago es decisión explícita fuera de alcance; se compensa con R3/R4.
- **D-NO-VERIFICADOS:** (1) bfcache/timers en celular real; (2) HTTP 404/headers reales en runtime Next y detrás de proxy de producción; (3) valor real de `reservation_ttl_minutes` en producción; (4) logs productivos de pedidos pendientes duplicados. Todos requieren verificación en apply/operación; no se inventan valores.


## Tasks

- T1 (S1) inline hecha — AC-R1-1..4: eventos visibilitychange/pageshow en poller, guard de secuencia, QR poll + redirect único. Evidencia: `order-status-poller.test.ts`, `order-resume.test.ts`, `qr-resume.test.ts` verdes (GREEN).
- T2 (S2) inline hecha — AC-R2-1..5: estado efectivo expired en servidor, guard en startOrderPayment, copy de UI. Evidencia: `order-effective-status.test.ts`, `order-read.test.ts`, `order-read-effective.test.ts`, `order-payment-guard.test.ts`, `order-payment.test.ts`, `order-status-copy.test.ts`, `checkout-error-copy.test.ts`, `order-access-panel-static.test.ts`, `order-expired-ui.test.ts` verdes (GREEN).
- T3 (S3) inline hecha — AC-R3-1..4: sin reintento en expirado, endpoint /repurchase (contrato), repoblar carrito, re-cotización. Evidencia: `order-repurchase.test.ts` (8/8 con BD real), `repurchase-cart.test.ts` (6/6) verdes (GREEN).
- T4 (S4) inline hecha — AC-R4-1..5: puntero en sessionStorage, aviso en carrito/checkout, borrado por estado. Evidencia: `pending-order-storage.test.ts` (12/12), `pending-order-banner.test.ts` (5/5), `checkout-payment-client-static.test.ts` (3/3) verdes (GREEN).
- T5 (S5) inline hecha — AC-R5-1..4: deuda D-LATE-PAYMENT y TTL `reservation_ttl_minutes` documentados en `specs/checkout-reanudar/explore.md` y `spec.md`; diff sin cambios en `src/features/payments/**`, `src/features/admin/**`, `src/features/entrega/**` ni migraciones. Evidencia: grep + `git diff --name-only` (GREEN). AC-R5-4 queda `[NO VERIFICADO]` (logs productivos fuera de alcance).
- T6 (S6) inline hecha — AC-R6-1..3: 404 HTTP real en /pedido/[token] y headers no-store/no-referrer/noindex. Evidencia: `headers.test.ts`, `order-http-status.test.ts` (7/7 contra `next start` local en slot 3001: 404 real, 200 válido, UI not-found en payload, headers en /pedido y QR, 404 uniforme); validación de token fuera de `<Suspense>` (GREEN). Header final detrás de Traefik productivo queda `[NO VERIFICADO]`.
## Log

- L1: pedido original no registrado (Engram sin prompts; primera mención: specs/checkout-reanudar/spec.md).
- L2: migración SDD→ODD (ronda 7): spec original movida a docs/specs-historico/checkout-reanudar/spec.md (sello 2026-12-14 sha256:1f133bdbc75c). Este documento la sucede; ACs textuales.
- L3: parcialmente implementado por ciclos sucesores (storefront/pagos): base del poller y ORDER_NOT_PAYABLE ya en main; R1 (eventos), R3 (recompra) y R4 (puntero) pendientes. Verificar contra main antes de aplicar.
- L4 (2026-12-15): implementación en worktree `checkout-reanudar` (slot 1, puerto 3001, BD `playnex_s1_test`). Suites verdes observadas: `scripts/run-storefront-tests.mjs` 171 pass / 6 skip (los 6 HTTP corren aparte); `scripts/run-checkout-tests.mjs` 178/178; integración focalizada de checkout+storefront 29/29; HTTP real con `next start` local 7/7. `npm run typecheck` y `npm run lint` (0 errores) verdes. `build` verde con `NEXT_PUBLIC_APP_URL=https://playnexstore.com` (el `.env.local` del slot apunta a localhost y el guard de build lo rechaza; no se modificó `.env.local`). Nota de test: en Next 16 el 404 real por `notFound()` serializa la UI `order-not-found` en el payload RSC con atributos escapados en vez de HTML plano; se aceptó esa forma escapada en `order-http-status.test.ts` (declarado antes de tocar el assert), sin relajar el status 404 ni la presencia de la UI. Fuera de alcance/no verificado: smoke en celular físico (AC-R1-5), logs productivos (AC-R5-4) y headers detrás de Traefik productivo (AC-R6-2). Deuda D-LATE-PAYMENT sigue BLOQUEANTE para dinero real.
- L5 (2026-12-15): verificación completa y commit de unidad. Primera pasada de `sdd:verify` falló solo en el test preexistente de performance `tests/paginas/sanitize-perf.test.ts` (p95 159.38 ms > 100 ms por flake de carga; ajeno al diff); no se modificó el test. Re-ejecución aislada de `test:paginas` 164/164 verde y segunda pasada completa de `NEXT_PUBLIC_APP_URL=https://playnexstore.com npm run sdd:verify` 26/26 gates verdes (6 gates + 20 gatesSensibles, `sensible: true`). Commit de unidad `f46bcde` (tree verificado `a94d67796998ead61857dd966376f68d78cb5934`), 0 trailers de IA. El commit supera la guía de 400 líneas (3027 stageadas) porque la unidad R1–R6 incluye el endpoint nuevo, la lógica de estado efectivo, los componentes/banners de UI, los headers de proxy, los tests de cada AC y el documento ODD; no se partió artificialmente para no separar tests/docs del comportamiento. `Risk: none (sin cambios de auth/permisos/secretos/guards ni migraciones; el endpoint nuevo reutiliza auth por token y rate limit existentes, con tests y gates sensibles verdes)`. Veredicto por AC: R1–R6 implementados y con sentinels verdes; AC-R1-5 (celular físico), AC-R5-4 (logs productivos) y header final detrás de Traefik (AC-R6-2) siguen `[NO VERIFICADO]` según el spec. La actualización final de este Log se commitea aparte con su recibo rápido. `Estado: abierta` hasta el merge.

=== RECIBO SDD ===
tree a94d67796998ead61857dd966376f68d78cb5934
head 885a93b11631e9ebbcae9b78676f57da3bbf627a
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node --test .cursor/scripts/sdd/*.test.mjs
build: exit 0 · npm run build
test:pg-db-integration: exit 0 · node scripts/pg-test-preflight.mjs --require --run "node --test scripts/pg-test-db.integration.test.mjs"
test:cuenta: exit 0 · npm run test:cuenta
test:email: exit 0 · npm run test:email
test:theme: exit 0 · npm run test:theme
test:vemper: exit 0 · node scripts/run-vemper-tests.mjs
test:pg: exit 0 · npm run test:pg
test:entrega: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:entrega"
test:pagos: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:pagos"
test:antifraude: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:antifraud"
test:admin: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:admin-suite"
test:storefront: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:storefront"
test:checkout: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:checkout"
test:acceso: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:acceso"
test:ops: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:ops"
test:paginas: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:paginas"
test:home-editable: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:home-editable"
test:migrations: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:migrations"
test:catalogo: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:catalogo"
test:pg-isolation: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:pg-isolation"
escrito /root/proyectos/ecommerce.wt/checkout-reanudar/.sdd/receipt.json
==================
- L6 (2026-12-15): conciliación contra main `885a93b` y reparto R2/R5 con `pagos-pago-tardio` (documento abierto, sin implementar). Verificado en main: `order-status-poller.ts` ya tenía `ORDER_POLL_INTERVAL_MS=5000`, `fetchOrderState` y `startOrderStatusPoll` sin `visibilitychange`/`pageshow` ni guard de secuencia; `order-payment.ts` ya tenía `ORDER_NOT_PAYABLE` pero sin estado efectivo por reloj; `order-read.ts` devolvía `status` crudo; no existían `/repurchase`, puntero `pnx.pending_order.v1` ni headers `X-Robots-Tag` para `/pedido` y `/checkout/pago`; `/pedido` resolvía `notFound()` dentro de la rama de `PedidoBody`. Conflictos reales con ciclos archivados: ninguno pendiente; `checkout-turnstile` ya está integrado en main y solo se añadió `rememberCreatedOrder` en `checkout-payment-client.tsx` tras el `201`. Reparto R2/R5: `checkout-reanudar` implementa R2 (lectura y `startOrderPayment` con el predicado `pending_payment && expires_at <= now -> expired`, UI de no pagable y sin reintento) y R3/R4; `pagos-pago-tardio` conserva la propiedad de `confirmPayment`/`expireOrder`/cola admin con el mismo predicado D3 (`effective_expired`), sin que esta unidad toque `src/features/payments/**` ni `src/features/admin/**`. Si se aplica solo `checkout-reanudar`: se cierra la UI/lectura y `startOrderPayment` devuelve 409, pero `confirmPayment` sigue aceptando un pago con `expires_at` vencido si el cron no corrió (D-LATE-PAYMENT sigue bloqueando dinero real). Si se aplica solo `pagos-pago-tardio`: se audita el pago tardío pero la UI/lectura seguirían mostrando `pending_payment` hasta el cron y no habría recompra/puntero. Orden acordado: `checkout-reanudar` primero; `pagos-pago-tardio` después reutiliza el mismo predicado. `## Specs` no se enmendó; sello de aprobación `sha256:48a765cb970c` intacto.
- L7 (2026-12-15): respuestas del dev a las preguntas abiertas ("los 3 si"): (1) priorizar `pagos-pago-tardio` ahora — todavía no se abrió su worktree porque el kit rechaza el choque de paths con la feature `checkout-reanudar` abierta (`src/features/checkout/**`, `tests/checkout/**`, `tests/pagos/**`) y el orden acordado es `checkout-reanudar` primero; (2) el dev confirmó que `store_settings.reservation_ttl_minutes` en producción sigue en 20 (confirmación del dev, no verificada por el agente porque el acceso a pg-prod está fuera de alcance); (3) PR creado: https://github.com/crayolito/ecomerce-playnex/pull/11 (sin merge ni `wt done`). El smoke manual en celular físico (AC-R1-5) queda pendiente para el dev.
📚 Referencias cargadas: constitution.mdc, constitution-fases.mdc (291ae5bf), constitution-codigo.mdc, odd-kit.mdc, git-espacio.mdc, engram.mdc, codegraph.mdc.
