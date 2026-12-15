# Spec — Storefront (camino de venta real)

> Fuente: `specs/storefront/explore.md` (riesgo **ALTO**, camino crítico de dinero) + decisiones del dev 2026-12-08.
> **Checkpoint DEV: PENDIENTE de re-sello** — spec sellada 2026-12-09 (`sha256:312ffa15809c`) y **enmendada** el 2026-12-10 (enmienda 7, `link` con el read-model de Cuenta); el hash anterior quedó invalidado.
> Esta feature construye el **borde** de la venta real. El núcleo de dinero ya existe y está probado nivel 3; lo que falta es la superficie HTTP, el carrito real y la UI que consume datos reales.
>
> **Enmienda 3 (2026-12-08) — vinculante.** Corrige: (a) coherencia de rutas de pago (método se elige en `/checkout/pago` **sin token**); (b) headers por `src/proxy.ts` con matcher obligatorio (Storefront es dueño); (c) catálogo de errores 22 + `UNAUTHENTICATED` = 23 + fallback; (d) **SUPERADO por la enmienda 4**: el borde descarta (`strip`) los campos prohibidos, no los rechaza; (e) `claim` con email incorrecto = `ORDER_NOT_FOUND` (V4); (f) `D-STOCK-PAID` **CERRADA** (V7); (g) carrito **sin moneda** (se decide en quote/create); (h) IP por helper/proxy confiable (V1); (i) semántica de fallo de pago sin ambigüedad; (j) Pagos **todavía no** persiste `qr_payload` (V5) → la unidad sigue; (k) DTO de entrega propiedad de Entrega; (l) dependencia explícita de la confirmación admin de QR; (m) `inputData` no secreto con límites.
>
> **Enmienda 4 (2026-12-08) — vinculante (micro).** (a) **Mass assignment:** el borde **ignora** (`strip`) los campos prohibidos — se elimina `.strict()` y el `422`; queda **una sola prueba** de que el total lo pone el servidor (AC-SF-03 reescrito, design §3.1, tasks T1/T12). Razón: `constitution-fases.md:60` manda «campo prohibido en el body → se ignora»; rechazar con 422 convierte un campo de más en un fallo de venta. (b) `src/lib/net/client-ip.ts` **no existe en `main`** ⇒ T12b sigue como unidad propia (no se reutiliza nada). (c) `STATUS.md:14` se corrige para decir la verdad exacta del sello.
>
> **Sello previo INVALIDADO:** el `Aprobado por dev: 2026-12-08 sha256:10d70f48be56` del final se calculó sobre el cuerpo anterior. Esta enmienda cambia el cuerpo ⇒ el hash ya **no** coincide (el gate lo detecta). Re-sellar **solo el DEV**: `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/storefront`.
>
> **Enmienda 5 (2026-12-08) — vinculante (micro).** (a) **Puerto de entrega real (B4):** `src/features/entrega/ports/order-delivery-view-port.ts` **existe en `main`** y está cerrado (implementado por `get-order-delivery-view.ts`; el propio puerto declara «Contrato que consume Storefront (AC-E18)»): Storefront **lo reutiliza** — se elimina el stub de DTO y la creación de un `order-delivery-view-port.ts` propio en `order-confirmation/`. Firma verificada: `getOrderDeliveryView(input: OrderDeliveryViewInput): Promise<OrderDeliveryViewDTO>` con `OrderDeliveryViewInput = { token } | { orderId; viewer? }`. Actualiza la fila Entrega de §Dependencias y `AC-SF-17`; tasks T18 reescrito, design §2/§4.4/§8. (b) El sello vigente `sha256:c1877d15a757` queda **invalidado por esta enmienda** (el gate lo detecta). Re-sellar **solo el DEV**: `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/storefront`.
>
> **Enmienda 6 «reembolso por ítem» (2026-12-09, decisión DEV — vinculante).** (a) **Email del invitado obligatorio** en front (`/checkout/pago`) y `createOrder` (AC-SF-32; `ck_order_buyer` ya lo garantiza en backend) + **correo de confirmación del pedido** con link `/pedido/[token]` e instrucciones si falla el pago, por el puerto `TransactionalEmail` (dueño Checkout, post-commit). (b) **Estado de reembolso por ítem** en `/pedido/[token]` (AC-SF-33): texto simple `solicitado / aprobado / completado / rechazado`, **sin** motivo interno de rechazo (solo `audit_log`), botón por ítem (superficie dueño: `specs/entrega-chat` AC-C15). (c) **Códigos nuevos** en el catálogo de copy en español: `REFUND_ITEM_NOT_IN_ORDER`, `REFUND_ITEM_ALREADY_ACTIVE`, `REFUND_EXCEEDS_ITEM_PAID`. (d) **Umbrales antifraude** se configuran desde el Admin (`fraud_settings`, pantalla CFG — AC-CFG-7 de `specs/admin`), **nunca por env** (go-live). El sello previo `sha256:c1877d15a757` quedó invalidado; **re-sellado 2026-12-09** (autorización explícita del DEV a este agente; hash vigente en la línea final del archivo).

> **Enmienda 8 (2026-12-10) — fundida desde `specs/storefront/ENMIENDA-01-paths-y-t26.md` (auditoría A-06; APROBADA por el dev, se funde como enmienda).** (a) Los tres globs `data/cart-view*`, `data/checkout-pago*` y `data/order-confirmation*` eran **demasiado anchos** para el gate (`sdd-gate.mjs` exige mínimo 2 segmentos literales y los descarta): la spec creía cubrir esos fixtures y **no los cubría**. Se reemplazan por los archivos exactos que existen en el repo (verificados: `ls data/` → `cart-view.ts`, `cart-view.types.ts`, `checkout-pago.ts`, `checkout-pago.types.ts`, `order-confirmation.ts`, `order-confirmation.types.ts`). (b) **T26 (CTA del PDP) verificada hecha**: `rg pedidoHref src/features/product-detail` devuelve **0 resultados** — se marca `- [x]` en `tasks.md` con esa evidencia (pedida por la misma enmienda). El sello vigente queda invalidado por esta enmienda; **re-sellar solo el DEV** (`node .cursor/scripts/sdd/sdd-gate.mjs approve specs/storefront`).
>
> **Enmienda 7 (2026-12-10) — vinculante (ciclo 2 de Cuenta).** (a) **`link` deja de esperar a Acceso:** `emailVerified` se lee del **read-model de Cuenta** (`AccountSettingsDTO.emailVerified` vía `loadAccountSettings`), no de `SessionDTO`. Acceso está **sellado** (`SessionDTO { userId, role }`, `src/lib/session/types.ts:1-2`) y no se toca. (b) El guard de `src/app/api/orders/[token]/link/route.ts` pasa a resolver el flag con `loadAccountSettings(pool, session.userId)` y lo entrega a `linkGuestOrderToUser({ …, emailVerified })` (`order-access.ts:233-241`), que ya lo recibe como input: **no** cambia la firma del dominio ni los códigos de error. (c) `settings === null` (usuario borrado/inexistente) ⇒ `emailVerified = false` ⇒ `403 EMAIL_NOT_VERIFIED` (fail-closed). (d) `AC-SF-21` se reescribe con el camino verificado; `AC-SF-24` **no cambia** (no hay códigos nuevos). El sello previo `sha256:312ffa15809c` queda **invalidado** por esta enmienda; re-sellar **solo el DEV**: `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/storefront`.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
Lectura: src/lib/account/dto/types.ts 725c6b66
Lectura: src/lib/account/queries/account-summary.ts 382b7215
Lectura: src/app/api/orders/[token]/link/route.ts 62d6b3be
Lectura: src/features/checkout/lib/order-access.ts f12be490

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
- `data/cart-view.ts`
- `data/cart-view.types.ts`
- `data/checkout-pago.ts`
- `data/checkout-pago.types.ts`
- `data/order-confirmation.ts`
- `data/order-confirmation.types.ts`
- `tests/storefront/**`
- `scripts/run-storefront-tests.mjs`
- `scripts/run-storefront-mutation.mjs`
- `specs/storefront/**`

> Los headers de `/pedido`, `/checkout/pago` y `/api/orders` se emiten desde `src/proxy.ts` (Next 16 renombró `middleware` a `proxy`; verificado en `node_modules/next/dist/docs/01-app/01-getting-started/16-proxy.md:12-14`). **`next.config.ts` entra solo como fallback**: si el test HTTP de AC-SF-18 demuestra que Next pisa `Cache-Control` en la respuesta dinámica, el matcher se traslada a `headers()` y se amplía el scope a ese archivo (no se hace por las dudas). Entrega y Cuenta referencian este mecanismo; no crean otro.
> No hay migración nueva: el carrito vive en el cliente y todas las columnas que la UI necesita ya existen (`orders`, `order_items`, `payments`, `deliveries`).

## Problema

La tienda es una maqueta: carrito en `useState` sobre `data/*.ts`, checkout y QR con totales de fixture y countdown inventado, `/pedido/[id]` con mocks para ids cortos, y el CTA del PDP navega a `/pedido/{slug}`. El backend real (`createOrder`, `startPaymentInTx`, `confirmPayment`, webhook, cron) **no tiene ningún caller en `src/`**: toda la venta está desconectada. Además hay 5 familias de formateadores de moneda y `formatVariantPrice` tiene default `USD`, por lo que la pantalla del QR (método BOB) muestra un importe USD.

Consecuencia: no se puede vender. Y si se cablea mal, el resultado es stock mal reservado, doble pedido por doble submit, o un total que el cliente cree distinto del que se cobra.

## Objetivo

Que un comprador real complete **PDP → carrito → checkout → pago → seguimiento del pedido** contra datos del servidor, con un único formateador de moneda, mapeo completo de errores a copy en español, y sin ninguna fuente de verdad en el cliente (precio, stock, total, estado).

## Decisiones

### D1 — Carrito en el cliente (`localStorage`), servidor autoritativo (decisión del dev, propuesta)

- El carrito vive en el navegador bajo `pnx.cart.v1`, sin tabla ni API de carrito. Guarda por línea: `variantId`, `quantity`, `inputData` y un **snapshot de display** (`display`: título, variante, imagen, `unitPriceAmount`). **No guarda moneda**: la moneda es una decisión de la cotización/creación, no del ítem.
- La moneda se decide en **quote/create** con la cookie del selector de moneda (`read-currency.ts`, la misma que usa el catálogo). Cambiar el selector **re-cotiza** (nuevo `POST /api/orders/quote`): no hay modal de "vaciar y cambiar", no se borra el carrito y no hay carrito monomoneda.
- El snapshot es **solo display**: se etiqueta como estimado en la UI y **nunca** viaja como precio autoritativo. `createOrder` ya ignora `clientQuotedTotal`/`clientQuotedPrices` (`create-order.ts:68-70`) y re-resuelve precio, stock y FX congelado en la TX.
- **Trade-off de no persistir la moneda:** el `display` guardado puede mostrar el importe de la moneda anterior hasta que el quote responda; se rotula "estimado" y se refresca con el quote. La matriz método×moneda se evalúa en create con la moneda vigente, no con una moneda congelada en el carrito.
- **Trade-offs aceptados:** sin carrito multi-dispositivo ni entre sesiones distintas del mismo navegador; sin analítica de abandono server-side (no hay señal de carrito en el backend); sin recuperación de carrito tras borrar datos del sitio; el precio mostrado puede quedar viejo hasta el quote/creación.
- **Reversibilidad:** la UI consume un store con contrato propio (`CartStore`), no `localStorage` directo. Migrar a carrito server-side = reemplazar el adaptador de persistencia y agregar `POST/GET /api/cart` + tabla; las pantallas y el mapeo a `CreateOrderLineInput` no cambian. Costo estimado: 1 migración + 2 endpoints + 1 adaptador. Nada del camino de dinero depende de esta decisión (el servidor ya es la fuente de verdad).

### D2 — Superficie de servidor: Route Handlers, no Server Actions

- `POST /api/orders`, `POST /api/orders/quote`, `POST /api/orders/recover`, `GET /api/orders/[token]`, `POST /api/orders/[token]/payment`, `POST /api/orders/[token]/claim`, `POST /api/orders/[token]/link`.
- Motivo: el repo ya usa `route.ts` para bordes con `PoolClient` + `toProblemResponse` (webhooks/cron), tiene contrato de error RFC 9457 listo y necesita headers propios (`Idempotency-Key`, `Cache-Control: no-store`, `Retry-After`). Las Server Actions obligarían a otro contrato de error (`toActionError`) y no expresan headers de transporte.
- Todos `runtime = "nodejs"` (usan `pg`), `dynamic = "force-dynamic"`, respuesta `Cache-Control: no-store`.

### D3 — `createOrder` se dispara al confirmar método en `/checkout/pago` (ruta **sin token**), no en `/checkout`

- Rutas coherentes (corrige la enmienda 3):
  - `/checkout` = revisión + cotización del servidor (lectura pura).
  - `/checkout/pago` (**sin token**) = elegir método + email invitado + Turnstile + `handleCheckout` → `POST /api/orders` con `Idempotency-Key`. Ahí nace el pedido y el token.
  - Tras `201`: `qr_bob` → `/checkout/pago/[token]/qr`; `binance_pay` → `checkout_url` externo; `wallet` → `/pedido/[token]`.
  - **Eliminado:** `/checkout/pago/[token]` como pantalla de selección de método (no existe un pedido antes de crearlo). Con token solo queda la vista del QR: `/checkout/pago/[token]/qr`.
- `/checkout/pago` no conoce el token (aún no hay pedido) y no recibe la moneda por query: la toma de la cookie del selector y el servidor la revalida.
- Evita pedidos huérfanos si el usuario nunca elige método (y los que abandona pagan expiran por TTL).
- El total que el usuario ve antes de pagar es el **del servidor**: el quote resuelve con `resolveUnitPrice` + `loadLatestUsdToBobRate` y no escribe nada. La creación vuelve a resolver (nunca confía en el quote).

### D4 — Lectura de pedido: un solo endpoint de estado

- `GET /api/orders/[token]` devuelve `{ order, payment, items }` con allowlist. Sirve al poll de 5 s, a la pantalla QR y a `/pedido/[token]`; menos superficie = menos lugares donde filtrar datos internos.
- Los ítems siguen el contrato `OrderDeliveryViewDTO` de `specs/entrega-chat` (`publicCode`, `status`, `items[]` con `fulfillmentStatus` y `content`). `content` es `null` hasta que Entrega implemente el descifrado de `deliveries.content_enc` (no existe en `src/`).

### D5 — Token en el segmento, headers por `proxy.ts` (Storefront es dueño del archivo)

- Token de **pedido** opaco en el path, nunca en query (`/pedido/[token]`, `/checkout/pago/[token]/qr`). Coincide con la enmienda 2 de `specs/entrega-chat`.
- **Mecanismo único y verificable (V2):** `src/proxy.ts` (Next 16: `proxy` reemplaza `middleware`) emite `Referrer-Policy: no-referrer` + `Cache-Control: no-store`. Corre antes del render tanto en la request HTML como en la request RSC del mismo path (`node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md:474-476`: durante RSC Next alinea ambas), y permite fijar headers de respuesta (`:412-441`). `headers()` de `next.config.ts` queda como **fallback** documentado (el S2 exige un matcher explícito; si la verificación HTTP demuestra que Next pisa `Cache-Control` en la respuesta dinámica, se traslada el matcher a `next.config.ts` y se ajusta el scope).
- **Matcher obligatorio:** `/pedido/:path*`, `/checkout/pago/:path*`, `/api/orders/:path*` **más** las rutas con token de Cuenta (`/verificar-correo/:path*`, `/recuperar-contrasena/:path*`) por dependencia declarada (ver Dependencias). El valor tiene que ser constante para el análisis estático del build.
- Storefront es **dueño** de `src/proxy.ts`; Cuenta y Entrega **no** crean otro mecanismo (solo lo referencian).

### D6 — Moneda: un solo formateador, sin default

- Fuente única: `src/lib/currency/money.ts` (`formatMoney`, `formatCents`). Se elimina el default `USD` de `formatVariantPrice` (la moneda pasa a ser obligatoria) y las pantallas de venta dejan de usar `formatBs`/`formatUsdFace`/`formatUsdtFromBs`.
- El precio de giftcard en USD es cara del producto, no moneda de venta: queda como está y se declara fuera del camino de venta.

### D7 — Idempotencia y Turnstile en el borde

- `Idempotency-Key` obligatorio (header). La clave se genera por intento de compra y se reutiliza en reintentos; si el carrito cambia, se genera nueva. Scope/TTL ya existen (`idempotency.ts:7-8`, 24 h).
- Turnstile solo para invitado (create + recover), falla cerrada, según `specs/checkout/spec.md:40,44,79-80`.

### D8 — `link` verifica el email con el read-model de Cuenta (Acceso sellado)

- `SessionDTO` **no** tiene `emailVerified` (`src/lib/session/types.ts:1-2`) y Acceso está **sellado**: no se toca. El flag se lee del read-model de Cuenta: **`AccountSettingsDTO.emailVerified`** (`src/lib/account/dto/types.ts:58-63`) vía **`loadAccountSettings(db, userId)`** (`src/lib/account/queries/account-summary.ts:55-73`), que lo deriva de `users.email_verified_at`.
- El guard vive en `POST /api/orders/[token]/link`: `loadAccountSettings(pool, session.userId)` → `linkGuestOrderToUser({ …, emailVerified })` (`order-access.ts:233-241`). `null` (usuario inexistente/borrado) ⇒ `emailVerified = false` ⇒ **fail-closed** `403 EMAIL_NOT_VERIFIED`. La verificación del correo (envío/consumo del token) sigue siendo de Acceso/Cuenta, **fuera** de esta feature; Storefront solo **lee** el flag del propio `session.userId` (sin IDOR: no recibe un `userId` de cliente).
- No hay códigos de error nuevos: `EMAIL_NOT_VERIFIED` (403) y `UNAUTHENTICATED` (401) ya están en el catálogo (AC-SF-24).

## MoSCoW

### Must

1. Carrito cliente con `variantId`/`quantity`/`inputData`/`display` (**sin moneda**), persistente y versionado, hidratación sin mismatch.
2. `POST /api/orders/quote` de solo lectura (precio/stock/FX del servidor, sin escrituras).
3. `POST /api/orders` con body validado, `Idempotency-Key`, Turnstile guest, rate limit y mapeo RFC 9457. **Email del invitado OBLIGATORIO** (enmienda por ítem 2026-12-09, punto 3 del DEV): `guestEmail` requerido en el schema del borde y en la UI de `/checkout/pago` cuando el comprador es invitado — el backend ya lo garantiza con `ck_order_buyer` (`0001:299-301`); ausente/inválido ⇒ `VALIDATION_FAILED` con error inline. **Correo de confirmación del pedido** con el link `/pedido/[token]` y las instrucciones si falla el pago (reintentar desde el link o `/pedido/recuperar`), vía el puerto `TransactionalEmail` (dueño Checkout, envío post-commit).
4. `POST /api/orders/[token]/payment` (iniciar/reintentar pago; devuelve el pago abierto si ya existe).
5. `/checkout` real (sin mocks de sesión, email ni totales); `/checkout/pago` (**sin token**: método + email + captcha + create) y `/checkout/pago/[token]/qr` con datos de `payments`. No existe `/checkout/pago/[token]` como pantalla de método.
6. `/pedido/[token]` real: 6 estados → copy español, ítems según `OrderDeliveryViewDTO`, poll 5 s, 404 genérica. **Estado de reembolso por ítem (enmienda por ítem):** cada ítem muestra su estado de reembolso en **texto simple** (`solicitado / aprobado / completado / rechazado`) cuando existe solicitud; **sin** el motivo interno de rechazo (solo `audit_log`, Admin), **sin** montos del cliente y con los **códigos de error nuevos** en el catálogo de copy (`REFUND_ITEM_NOT_IN_ORDER`, `REFUND_ITEM_ALREADY_ACTIVE`, `REFUND_EXCEEDS_ITEM_PAID`). El botón "pedir reembolso" opera **por ítem** (el usuario elige el ítem; superficie y acción: dueño `specs/entrega-chat` AC-C15).
7. Headers `no-store`/`no-referrer` en `/pedido`, `/checkout/pago` y `/api/orders` (mecanismo único de `src/proxy.ts`).
8. `POST /api/orders/recover` (Turnstile + 5/h) y `POST /api/orders/[token]/claim`.
9. CTA del PDP: agrega al carrito y navega a `/carrito`; `/pedido/{slug}` deja de existir como destino.
10. Un solo formateador de moneda; moneda obligatoria en el camino de venta.
11. Catálogo de copy en español para **todos** los códigos de checkout/pagos (incluidos los 3 códigos de reembolso por ítem).
12. Mapeo de ids de método de UI (`binance-pay`, `qr-boliviano`, `wallet`) a los reales (`binance_pay`, `qr_bob`, `wallet`).
13. Testing nivel 3 del borde nuevo + nivel 2 de las piezas puras; mutation acotada.

### Should

1. `POST /api/orders/[token]/link` (verifica `emailVerified` del read-model de Cuenta; sin sesión `401`, sin verificar `403`).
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
| **Acceso** | `getSession()` → `SessionDTO { userId, role }`. **No** aporta `emailVerified` (decisión sellada, no se toca): el flag se lee de Cuenta (enmienda 7). Login/registro fuera de esta feature. | `src/lib/session/get-session.ts:29-41`, `types.ts:1-2`; `specs/acceso/spec.md` |
| **Pagos** | `StartPaymentPort` real, `payments` (estados, `expires_at`, `qr_payload`, `checkout_url`), `confirmPayment`, QR BOB **manual**. Esta feature **no** implementa proveedores. **`start-payment.ts` hoy NO persiste `qr_payload`/`provider_ref` para `qr_bob`** (solo binance: `start-payment.ts:78-110`; `createPayment` devuelve `providerRef: null`: `create-payment.ts:135-140`) → la unidad T13 (diff mínimo en Pagos) sigue vigente. | `src/features/payments/lib/start-payment.ts:49`, `create-payment.ts:110-140`, `qr-bob.ts:17-32` |
| **Entrega** | **Dueña de `OrderDeliveryViewDTO` y de su lector** (`OrderDeliveryItemDTO`/`OrderDeliveryViewDTO`, `specs/entrega-chat/spec.md` §4). El **puerto real ya existe en `main`**: `src/features/entrega/ports/order-delivery-view-port.ts` (enmienda 5, B4 — `getOrderDeliveryView(input): Promise<OrderDeliveryViewDTO>`, implementado por `get-order-delivery-view.ts`). Storefront **lo importa y consume**; **no** crea un `order-delivery-view-port.ts` propio ni un stub: en tests usa el tipo del puerto con un adapter de test que responde `content: null`. El descifrado de `deliveries.content_enc` sigue siendo de Entrega. | `src/features/entrega/ports/order-delivery-view-port.ts` (AC-E18), `specs/entrega-chat/spec.md` §4, design §3 |
| **Catálogo** | `resolveUnitPrice` (`ResolvedUnitPrice`), FX USD→BOB, disponibilidad de variante. | `src/features/product-detail/lib/price-resolver.ts`, `price-fx.ts` |
| **Antifraude** | `assertCheckoutAllowed` ya invocado por `createOrder`; esta feature no cambia umbrales. | `create-order.ts:189-195` |
| **Admin** | **Dependencia dura de venta:** confirma QR BOB manual (`adminConfirmQrBobPayment`, `qr-bob.ts:39-87`). Hoy **no tiene caller de producción** (solo tests, V3): la pantalla "Pagos por confirmar" + action wrapper son de Admin/ORD (enmienda 3 de `specs/admin`). Sin esa superficie, un `qr_bob` queda `pending` para siempre → **no hay venta de punta a punta**. También atiende la cola de reembolsos. | `qr-bob.ts:39-87`, `tests/pagos/qr-bob.test.ts:16,80-89` |
| **Cuenta** | Rutas con token `/verificar-correo` y `/recuperar-contrasena` (el reset vive bajo `recuperar-contrasena`; no existe `/reset`) necesitan el mismo `no-store`/`no-referrer`. Se agregan al matcher de `src/proxy.ts` de esta feature; Cuenta **no** crea otro mecanismo. **Read-model de verificación (enmienda 7):** expone `AccountSettingsDTO.emailVerified` con `loadAccountSettings(db, userId)`; Storefront lo **consume en lectura** para `link` (AC-SF-21). | `specs/cuenta/spec.md` §Dependencias, design §11.2; `src/lib/account/dto/types.ts:58-63`, `src/lib/account/queries/account-summary.ts:55-73` |

## Requisitos de go-live

| # | Requisito |
|---|---|
| **GL-SF-1** | **Sin la confirmación admin de QR manual no se habilita la venta.** `qr_bob` es el método BOB de v1 y su pago solo se confirma con `adminConfirmQrBobPayment`; mientras la pantalla/action de Admin ORD (enmienda 3 de `specs/admin`, `Q-ADM-QR-MANUAL`) no esté aplicada, un pedido `qr_bob` queda `pending_payment` hasta expirar. Go-live exige esa dependencia cerrada o el método deshabilitado (`payment_methods.is_enabled=false`), nunca un botón que prometa detección automática. |
| **GL-SF-2** | `payment_methods.is_enabled` coherente con env: sin credenciales Binance, `binance_pay` queda `PAYMENT_METHOD_DISABLED` (no se muestra como pagable). |
| **GL-SF-3** | Tasa USD→BOB vigente en `exchange_rates` (sin ella, quote/create fallan cerrado con 503 `FX_RATE_MISSING`). |
| **GL-SF-4** | Proxy confiable documentado en deploy (Traefik/Dokploy) para que la IP de rate limit/antifraude no sea spoofeable por `x-forwarded-for` (ver AC-SF-28). |

## Criterios de aceptación

| ID | Criterio verificable |
|---|---|
| **AC-SF-01** | Agregar una línea desde el PDP y recargar conserva la línea (mismo `variantId`, `quantity`, `inputData`, `display`). **No** se persiste moneda; cambiarla en el selector re-cotiza sin vaciar el carrito. Evidencia: test del store con `Storage` fake + test de re-quote + verificación manual. |
| **AC-SF-02** | Payload inválido, `version` desconocida o `localStorage` inaccesible → carrito vacío, sin excepción ni crash de render. Evidencia: tests de `readCartState`. |
| **AC-SF-03** | **Mass assignment (corregido por la enmienda 4):** el borde **ignora** (`strip`) los campos no declarados (`total`, `unitPrice`, `priceAudience`, `role`, `userId`, `clientQuotedTotal`): un body con campo extra **no se rechaza** — Zod descarta las claves desconocidas y el request sigue (`constitution-fases.md:60`: «campo prohibido en el body → se ignora»). **Una sola prueba:** `POST /api/orders` con `total`/`clientQuotedTotal` manipulados responde `201` y `orders.total` es el que calcula el servidor (`createOrder` recalcula, `create-order.ts:68-70`); el valor del cliente nunca se persiste. |
| **AC-SF-04** | La hidratación no produce mismatch: el primer render no lee `localStorage` y no hay warning de hydration en consola. Evidencia: test del hook (estado inicial `null` → hidratado) y smoke en navegador. |
| **AC-SF-05** | `POST /api/orders/quote` **no escribe**: `orders`, `order_items`, `stock_units`, `payments` e `idempotency_keys` tienen el mismo conteo antes y después. Devuelve total del servidor. |
| **AC-SF-06** | Sin tasa USD→BOB vigente, `quote` y `create` responden `503 FX_RATE_MISSING` y **cero** escrituras. Evidencia: test con `exchange_rates` vacío (ya cubierto en `create-order.test.ts:142`; el quote repite el invariante). |
| **AC-SF-07** | `POST /api/orders` exige `Idempotency-Key`: sin header → `422 VALIDATION_FAILED`; con key → `201 { data: CreateOrderResult }` y `Cache-Control: no-store`. |
| **AC-SF-08** | Idempotencia: mismo key + mismo body → **mismo** `orderId`/`publicCode` y una sola fila en `orders`; mismo key + body distinto → `409 IDEMPOTENCY_CONFLICT`; 5 requests concurrentes con el mismo key → 1 orden. Evidencia: test de concurrencia sobre PG real. |
| **AC-SF-09** | Invitado sin token Turnstile (o token rechazado) → `422 CAPTCHA_FAILED` y cero filas. Con sesión no se exige captcha. |
| **AC-SF-10** | Rate limit: el request 11 de create en la ventana → `429 RATE_LIMITED` con `Retry-After`; recover 6/h → `429`. Evidencia: tests con reloj/ventana controlados y `__resetCheckoutRateLimits`. |
| **AC-SF-11** | Matriz método×moneda en el borde: BOB + `binance_pay` → `422 CURRENCY_METHOD_MISMATCH`; invitado + `wallet` → `422 WALLET_NOT_FOR_GUEST`; ids de UI mapeados a `binance_pay`/`qr_bob`/`wallet`. |
| **AC-SF-12** | `POST /api/orders/[token]/payment` con pago abierto devuelve el **mismo** `paymentId` y no crea otro; sin pago, crea uno. `qr_bob` persiste `payments.qr_payload` y `provider_ref='manual-qr:<paymentId>'` (hoy **no** lo hace: V5 → T13). Método deshabilitado → `422 PAYMENT_METHOD_DISABLED` y la orden sigue `pending_payment`. Fallo no-tipado del proveedor → `502 START_PAYMENT_FAILED` (ver AC-SF-30). |
| **AC-SF-13** | `/checkout/pago/[token]/qr` muestra monto, método y vencimiento **de `payments`** (cero constantes): el countdown se calcula desde `expires_at` con reloj inyectado; la lógica pura no usa `Date.now()`. Al vencer muestra "el pago expiró", nunca "detectaremos tu pago". |
| **AC-SF-14** | `/pedido/[token]` consulta `GET /api/orders/[token]` cada 5 s y actualiza el copy al cambiar `orders.status`. Evidencia: test del componente con `fetch` fake. |
| **AC-SF-15** | Token desconocido/malformado → `404 ORDER_NOT_FOUND` genérica, sin distinguir "no existe" de "hash no verifica". Nunca se renderiza un pedido mock por longitud del segmento. |
| **AC-SF-16** | Mapeo estado→copy cubre los 6 estados (`pending_payment`, `paid`, `fulfilling`, `completed`, `expired`, `cancelled`) y un fallback explícito; test recorre el enum y falla si falta copy. |
| **AC-SF-17** | El DTO de `items` respeta la allowlist: no expone `cost_*`, `failure_reason`, `access_token_hash`, `guest_whatsapp`, `payload_enc`, `content_enc` ni ids de `stock_units`. `content` es `null` mientras el acceso no esté autorizado para revelar (política de Entrega). **Fuente única (enmienda 5, B4):** los ítems viajan por el **puerto real** `src/features/entrega/ports/order-delivery-view-port.ts` (`getOrderDeliveryView`), ya commiteado en `main` — sin stub ni puerto duplicado; el contract test del shape consume ese tipo. Evidencia: contract test del shape. |
| **AC-SF-18** | Un **único** `src/proxy.ts` (dueño Storefront) aplica `Referrer-Policy: no-referrer` + `Cache-Control: no-store` con matcher obligatorio `/pedido/:path*`, `/checkout/pago/:path*`, `/api/orders/:path*` y, por dependencia, `/verificar-correo/:path*` + `/recuperar-contrasena/:path*`. Evidencia: test HTTP que cubre **HTML y payload RSC** (`?_rsc=`) de cada path y un path fuera del matcher (control negativo). Si la respuesta dinámica pisa `Cache-Control`, se traslada el matcher a `headers()` de `next.config.ts` y se re-ejecuta el mismo test. |
| **AC-SF-19** | `POST /api/orders/recover` con Turnstile + 5/h: email inexistente → `200` con lista vacía (nunca revela existencia); email existente → hasta 10 pedidos. |
| **AC-SF-20** | Claim (alineado al código real, V4): sesión dueña → `conversationId` (idempotente, reutiliza la abierta); usuario B sobre pedido de A → `404 ORDER_NOT_FOUND`; invitado con **email incorrecto** → `404 ORDER_NOT_FOUND` (`order-access.ts:184-186`), **mismo** código que "no existe", sin datos del pedido y sin distinguir existencia. `GUEST_EMAIL_MISMATCH` **no** se usa en este flujo. |
| **AC-SF-21** | Link (**enmienda 7**): sin sesión → `401 UNAUTHENTICATED`; con sesión cuyo `AccountSettingsDTO.emailVerified` = `false` (o `loadAccountSettings` = `null`) → `403 EMAIL_NOT_VERIFIED` (fail-closed); con sesión y `emailVerified` = `true` → vincula el pedido de invitado del token (la autoridad es la posesión del token, igual que la lectura: `linkGuestOrderToUser` no compara email) y responde `200 { data: { linked: true } }`; pedido ya vinculado o inexistente → `404 ORDER_NOT_FOUND`. El flag sale de Cuenta (`loadAccountSettings`, `src/lib/account/queries/account-summary.ts:55-73`), **nunca** de un campo del body ni de `SessionDTO`. Evidencia: test del route con un adapter/fake de `loadAccountSettings` (true/false/null) y un pedido real en PG. |
| **AC-SF-22** | CTA del PDP: click agrega la línea (con `variantId`, cantidad e `inputData` de los campos requeridos) y navega a `/carrito`; ningún flujo navega a `/pedido/{slug}`. |
| **AC-SF-23** | Moneda: `formatVariantPrice` exige moneda (sin default); carrito/checkout/pago/pedido usan solo `src/lib/currency/money.ts`; grep de `formatBs|formatUsdFace|formatUsdtFromBs` en esas vistas = 0; QR BOB muestra Bs y Binance muestra USD, cada uno con la moneda del pedido. |
| **AC-SF-24** | Catálogo de errores: **23 códigos** = los 22 aplicables al camino de venta + `UNAUTHENTICATED` (el 401 que exige AC-SF-21), todos con copy en español, más un **fallback genérico** para códigos desconocidos ("Algo salió mal. Probá de nuevo."). Un test recorre la lista cerrada y falla si falta uno; otro test pasa un código inventado y exige el fallback; la UI nunca muestra `detail` crudo del servidor. |
| **AC-SF-25** | Accesibilidad: labels reales en todos los inputs, errores asociados por `aria-describedby`, foco visible, flujo completo por teclado, touch targets ≥24 px, contraste AA. Evidencia: revisión + smoke de teclado. |
| **AC-SF-26** | `npm run test:storefront` verde (unit + PG), `npx tsc --noEmit`, `npm run lint` y `npm run sdd:arch` limpios. |
| **AC-SF-27** | Mutation acotada a los módulos puros nuevos: 0 sobrevivientes reales; equivalentes documentados; break 100. |
| **AC-SF-28** | **IP del cliente (nuevo).** Ningún route handler lee `x-forwarded-for` crudo. Se reutiliza un helper server-only `resolveClientIp(request)` (nuevo, en `src/lib/net/`) que (a) exige `TRUSTED_PROXY_HOPS`/`TRUST_PROXY` de env (verificada al iniciar; sin ella, falla cerrado y no inventa la IP), (b) toma el valor del hop confiable desde la **derecha** del header (Traefik agrega el peer; el valor más a la izquierda es controlable por el cliente), (c) valida con `isIP` y devuelve `null` si no es IP. Se reutiliza de `sanitizeIp` (`admin-mutation.ts:68-71`) **solo la validación con `isIP`**; **no** su selección de hop (`raw.split(",")[0]`, `:69`), que toma el extremo **izquierdo** (controlable por el cliente) — V1 lo marca como defecto. Por eso el helper nuevo vive en `src/lib/net/client-ip.ts` y los consumidores migran a él (Admin `admin-runtime.ts:13` pasa el header crudo y no valida hop). Tests: header spoofeado a la izquierda → la IP usada es la del hop; header ausente → `null` y rate limit por clave de respaldo documentada, nunca `"unknown"` compartido. **NO VERIFICADO:** la config exacta de Traefik/Dokploy (ver §NO VERIFICADO). |
| **AC-SF-29** | **`inputData` no secreto (nuevo).** El schema del borde acepta `inputData` como `Record<string,string>` no secreto: ≤ 10 claves, key ≤ 40 chars, value ≤ 500 chars, sin `<`/`>` ni caracteres de control; el total serializado ≤ 4096 bytes. Se persiste **solo** en `order_items.input_data` (jsonb) dentro de la TX de `createOrder` (`create-order.ts:334-360`, `0001_baseline.sql:326`); nunca en logs, `audit_log` ni en el DTO de la API. Test: exceso → 422; valor guardado en DB = el validado; log/audit sin el valor. |
| **AC-SF-30** | **Semántica de fallo de pago (nuevo, sin ambigüedad).** (a) `POST /api/orders`: si `createOrder` tuvo éxito pero `startPayment.ok=false`, responde **`201 { data: { ..., startPayment: { ok: false, code } } }`** y el pedido queda `pending_payment` (no es 502: la orden existe y se puede reintentar). (b) `POST /api/orders/[token]/payment`: `PAYMENT_METHOD_DISABLED` → `422`; cualquier fallo no-tipado del proveedor → **`502 START_PAYMENT_FAILED`** con `code` y la orden intacta en `pending_payment`. Test de ambos caminos + reintento exitoso reutilizando el pago abierto. |
| **AC-SF-31** | **Coherencia de rutas (nuevo).** `/checkout/pago` es la pantalla de método **sin token** (email invitado + Turnstile + create). Tras `201`: `qr_bob` navega a `/checkout/pago/[token]/qr`, `binance_pay` a `checkout_url`, `wallet` a `/pedido/[token]`. Grep de `/checkout/pago/[token]` como pantalla de método = 0; no hay ningún enlace que mande a `/checkout/pago/[token]` sin QR. |

| **AC-SF-32** | **Email del invitado obligatorio (nuevo, enmienda por ítem).** En `createOrderRequestSchema` `guestEmail` es **obligatorio** cuando no hay sesión (la UI lo exige en `/checkout/pago` antes de habilitar el CTA; backend: el `ck_order_buyer` de `0001:299-301` ya lo garantiza, el borde responde `VALIDATION_FAILED` con error inline). El **correo de confirmación del pedido** incluye el link `/pedido/[token]` y las instrucciones si el pago falla (reintento desde el link o `/pedido/recuperar`); se envía post-commit por el puerto `TransactionalEmail` (dueño Checkout). Test: invitado sin email ⇒ 422 + UI bloqueada; email del correo = el validado; el token del link coincide con el pedido creado. |
| **AC-SF-33** | **Estado de reembolso por ítem (nuevo, enmienda por ítem).** La vista `/pedido/[token]` muestra por ítem el estado de reembolso en texto simple (`solicitado / aprobado / completado / rechazado`) cuando existe solicitud; **sin** el motivo interno de rechazo, **sin** montos del cliente y **sin** datos de coordinación del invitado (`guest_whatsapp` sigue excluido por AC-SF-17). El botón de solicitud opera por ítem (superficie: dueño `specs/entrega-chat` AC-C15). Test: 2 ítems con estados distintos ⇒ 2 copias correctas; el motivo interno no aparece en el HTML/RSC; códigos `REFUND_ITEM_NOT_IN_ORDER`/`REFUND_ITEM_ALREADY_ACTIVE`/`REFUND_EXCEEDS_ITEM_PAID` presentes en el catálogo de copy en español. |

## Contrato de errores (copy en español)

Fuente de códigos: `src/lib/errors/codes.ts:1-41`; HTTP: `ERROR_HTTP_STATUS` (`:43-86`). Copy nuevo en `src/features/checkout/lib/checkout-error-copy.ts`, mismo patrón que `catalog-error-copy.ts`.

| Código | HTTP | Copy (título / acción) |
|---|---|---|
| `UNAUTHENTICATED` | 401 | "Necesitás iniciar sesión" / ir a login o seguir como invitado |
| `VALIDATION_FAILED` | 422 | "Revisá los datos" / marcar el campo inválido |
| `INPUT_DATA_INVALID` | 422 | "Faltan datos de este producto" / volver al carrito |
| `INPUT_SCHEMA_INVALID` | 422 | "Formato de datos inválido" |
| `CAPTCHA_FAILED` | 422 | "No pudimos verificar que sos humano" / reintentar el captcha |
| `CURRENCY_METHOD_MISMATCH` | 422 | "Ese método no sirve para esta moneda" / elegir otro |
| `WALLET_NOT_FOR_GUEST` | 422 | "La billetera requiere cuenta" / iniciar sesión o elegir otro método |
| `IDEMPOTENCY_CONFLICT` | 409 | "Ese intento ya se usó con otro carrito" / recargar el checkout |
| `VARIANT_UNAVAILABLE` | 409 | "Un producto ya no está disponible" / quitarlo del carrito |
| `INSUFFICIENT_STOCK` | 409 | "No hay stock suficiente" / ajustar cantidad |
| `GUEST_EMAIL_MISMATCH` | 422 | "El email no coincide con el del pedido" (**no** se usa en `claim`: ese flujo responde `ORDER_NOT_FOUND` para no filtrar existencia; queda para superficies que sí pueden nombrar el pedido) |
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

**Fallback genérico (obligatorio):** código desconocido (p. ej. un 500 de un proxy/CDN o un code nuevo sin copy) → título "Algo salió mal" + acción "Probá de nuevo en unos segundos" + `correlationId` visible. Nunca se muestra `detail`, stack ni código HTTP crudo. Total exigido por AC-SF-24: **23 códigos de la tabla (22 + `UNAUTHENTICATED`) + fallback**.

## Testing (escala de 3 niveles — fuente única)

### Nivel 3 — camino crítico (borde HTTP de dinero)

- `tests/storefront/api-orders.test.ts` (PG real, Docker local): create happy path; ignora precios del cliente; `FX_RATE_MISSING` sin escrituras; `IDEMPOTENCY_CONFLICT`; captcha faltante; matriz método×moneda; wallet invitado; rate limit 429; headers no-store; token A ≠ token B (404, sin datos).
- **Concurrencia (segundo eje):** 5 `POST /api/orders` en paralelo con el mismo `Idempotency-Key` → 1 orden; 2 compradores sobre la última unidad → 1 reserva y 1 `INSUFFICIENT_STOCK` (ya cubierto a nivel lib; se repite en el borde).
- **Contrato (segundo eje):** el route handler y el cliente de la UI comparten **el mismo** schema Zod (`src/features/checkout/lib/contract.ts`); un contract test valida request/response contra ese artefacto único, no contra dos mocks.
- **Tiempo (segundo eje):** countdown y expiración con `nowMs` inyectado; cero `Date.now()` en módulos puros.
- **Recovery de fallo parcial:** `startPayment` falla → el pedido existe en `pending_payment`, `startPayment.ok=false` y **no** hay `paid`; reintento con `POST .../payment` devuelve un pago usable.
- Seguridad: IDOR (token A/B), BFLA (`link`/`claim` sin rol o sin sesión), **mass assignment en el borde**: los objetos de request van **sin** `.strict()`, así que Zod **descarta** (`strip`) los campos desconocidos y el request sigue; `createOrder` recalcula el total desde el servidor, así que `clientQuoted*` nunca se persiste — **una sola prueba**: body con `total` manipulado ⇒ `orders.total` es el del servidor. IP: header spoofeado (AC-SF-28). `inputData`: límites y no-persistencia en logs (AC-SF-29).
- **Payment failure (AC-SF-30):** create con `startPayment.ok=false` → 201 y orden `pending_payment`; payment endpoint con proveedor caído → 502; reintento exitoso.
- **Headers (AC-SF-18):** matcher + HTML + RSC (`?_rsc=`) + control negativo de path fuera del matcher.

### Nivel 2 — flujos con lógica

- Carrito: agregar/quitar/actualizar cantidad, tope, **cambio de moneda del selector re-cotiza sin vaciar** (no hay moneda en el estado), versión desconocida, payload corrupto, `localStorage` que lanza.
- Mapeo carrito → `CreateOrderLineInput` (nunca incluye precio).
- Formateador: BOB/USD, montos string decimal, cantidad entera.
- Estado→copy (6 + fallback) y error→copy (**23 códigos + fallback genérico**, test de cobertura total y test de código desconocido).

### Nivel 1 — presentación

- Panel de pedido: poll con `fetch` fake, cambio de copy, 404, estados vacíos; smoke de teclado.

### Mutation testing

- Config nueva `tests/storefront/stryker.config.json`, script `scripts/run-storefront-mutation.mjs` (mismo patrón que `run-checkout-mutation.mjs`), `break: 100`.
- Set **solo módulos puros**: mapeo carrito↔línea, totales estimados, `format` wrapper, estado→copy, error→copy, helper de countdown. **No** se mutan orquestadores con PG (`create-order`, `start-payment`), igual que Checkout (memoria #1720).
- Sin sobrevivientes reales; equivalentes documentados como en Pagos/catálogo.

## Riesgos y deuda aceptada

| Riesgo / deuda | Impacto | Decisión |
|---|---|---|
| ~~**D-STOCK-PAID** heredada: un pedido `paid` deja `stock_units` en `reserved`~~ | — | **CERRADA (V7, commit `978a6ad`).** `releaseStockForOrder` filtra `o.status IN ('expired','cancelled')` (`stock.ts:63-78`): sobre un pedido `paid` es **no-op**. Test: `tests/checkout/release-stock-paid.test.ts` (asserta `released = 0` y `reserved` intacto). **Quién consume el stock de un pedido pagado:** Entrega al entregar (`stock_units.status='delivered'` con `delivered_at`); si un ítem `own_stock` queda `failed` definitivo, Admin lo libera a `void` (`releaseFailedItemStock`, AC-E17 de entrega-chat), **nunca** a `available`. Ni el TTL ni el release de Checkout tocan un `paid`. |
| `payment_methods.currency='USDT'` vs `orders.currency='USD'` | Falta comparación método↔orden | Storefront mapea por **código**, no por la columna `currency`; la inconsistencia queda registrada como deuda de Pagos. |
| QR BOB **manual** (admin confirma) | El usuario no ve confirmación automática | Copy explícito: "un administrador va a confirmar tu pago"; sin promesa de detección automática. |
| Rate limit in-memory, 1 réplica | En multi-instancia no limita global | **Won't** en esta feature; se declara. |
| `link` sin `emailVerified` en sesión | Un invitado no verificado no puede vincular su pedido | Fail-closed `EMAIL_NOT_VERIFIED`; el flag se obtiene del read-model de Cuenta (`loadAccountSettings`), no de Acceso (enmienda 7). |
| Quote vs create: dos rutas de resolución de precio | Divergencia silenciosa | Ambas llaman las **mismas** funciones (`resolveUnitPrice`, `loadLatestUsdToBobRate`, `totalFromSubtotalCents`); contract test compara quote contra total de create en el mismo carrito. |
| `content` de entrega siempre `null` | La confirmación no muestra credenciales todavía | Dependencia de Entrega; el DTO ya tiene el campo. |

## NO VERIFICADO

- Nombres de variables de entorno de Turnstile: el código las marca NO VERIFICADAS (`turnstile/verify.ts:13`) y no están en `.env.example`.
- Valor vigente de `exchange_rates` en el deploy y cumplimiento del requisito de go-live de `0004`.
- Presencia de credenciales Binance en el entorno real (sin ellas el método queda `PAYMENT_METHOD_DISABLED`).
- **Config real de Traefik/Dokploy para `x-forwarded-for`:** si el edge agrega el peer (append) sin sobrescribir, el valor izquierdo es spoofeable; el helper de AC-SF-28 toma desde la derecha, pero el número de hops confiables debe confirmarse en el deploy antes de go-live.
- **Precedencia de `Cache-Control`:** Next puede fijar su propio `Cache-Control` en respuestas dinámicas aun cuando `proxy.ts` setea el header. V2 confirma el **mecanismo** (proxy corre en HTML y RSC y permite headers), no la precedencia final: la cierra el test HTTP de AC-SF-18; si falla, el fallback es `headers()` de `next.config.ts` (documentado).
- Volumen real de pedidos/ítems y tasa de abandono (sin datos de prod).
- Si el comprador final verá BOB o USD por defecto: `shopHomeMocks.currencyLabel` es fijo BOB (`data/shop-home.ts:16`) mientras el precio del catálogo sale de la cookie (`read-currency.ts`).

## Contradicciones detectadas (no se editan specs ajenas)

1. `specs/checkout/explore.md:17` dice que no existen `create-order`/`reserve`/`expire`; **existen** (`create-order.ts:158`, `stock.ts:19`, `expire-order.ts:14,44`).
2. `specs/checkout/spec.md:20` lista `data/checkout.ts`, que **no existe** (sí `data/checkout.types.ts`).
3. `specs/catalogo/spec.md:68,119,212` define el PDP "sin checkout"; el código tiene un CTA que navega a `/pedido/{slug}` (`product-detail-client.tsx:60`) — esta spec lo corrige.
4. ~~`specs/entrega-chat/spec.md` AC-S9 exige headers vía `headers()` de `next.config.ts`; esta spec los emite desde `src/proxy.ts`.~~ **RESUELTA en la enmienda 3:** entrega-chat AC-S9 ahora referencia el mecanismo de Storefront (`src/proxy.ts`) y Entrega **no** implementa headers. Storefront es dueño del archivo (matcher de AC-SF-18).
5. `specs/checkout/tasks.md:42` marca `/pedido/[token]` como hecho; el poll es un `setInterval` sin fetch (`order-access-panel.tsx:28-36`) y faltan los headers.
6. `specs/checkout/spec.md:40` exige "Poll 5s"; hoy es placeholder.
7. `specs/checkout/spec.md:54,57` exige Turnstile + RL en recover; las libs existen pero **ningún caller** las aplica.
8. Forma del test de seguridad de la constitución ("IDOR → 403") vs `order-access.ts:180,186`: el código responde `404 ORDER_NOT_FOUND` a propósito (no filtrar existencia con token opaco). Esta spec **mantiene 404** y lo declara; si el dev prefiere 403, se cambia antes de apply.
9. `specs/checkout/spec.md:30` lista 10 códigos; el catálogo real tiene **22 aplicables al camino de venta + `UNAUTHENTICATED` = 23** (AC-SF-24). Esta spec cubre los 23 + fallback.
10. `specs/storefront/design.md` declaraba un `order-delivery-view.ts` propio; el dueño del DTO/lector es **Entrega** (enmienda 3). Se elimina el duplicado (S11). **Enmienda 5 (B4):** el puerto real `src/features/entrega/ports/order-delivery-view-port.ts` ya está en `main` y se reutiliza; el stub/plantilla de `order-confirmation/lib/order-delivery-view-port.ts` quedó eliminado de tasks/design. El sello previo `10d70f48be56` quedó invalidado por las enmiendas 3/4; el `c1877d15a757` queda invalidado por la 5 (ver cabecera).
11. La spec pre-enmienda fijaba carrito monomoneda y `/checkout/pago/[token]` como pantalla de método; ambas se corrigen (D1/D3). El sello previo queda invalidado (ver cabecera).
12. **Deriva por la enmienda 7 (2026-12-10):** `specs/storefront/design.md:187` y `tasks.md:105` todavía describen `linkGuestOrderToUser({ emailVerified: false })` hardcodeado. El contrato vigente es D8/AC-SF-21 (leer `AccountSettingsDTO.emailVerified` con `loadAccountSettings`). Se alinean al implementar la unidad de `link`; no se tocaron en esta enmienda para no reescribir design/tasks antes de que el dev selle.

## Fuera de alcance

- Login, registro, recuperación de contraseña y **emisión/consumo** de la verificación de email (dueño: `specs/acceso`/`specs/cuenta`). Storefront solo **lee** el flag ya verificado del read-model de Cuenta para `link` (enmienda 7).
- Proveedores de pago, webhooks, refunds y conciliación (dueño: `specs/pagos`).
- Fulfillment, chat de entrega y descifrado de credenciales (dueño: `specs/entrega-chat`).
- Configuración de admin, umbrales antifraude y cola de reembolsos (dueño: `specs/admin`, `specs/antifraude`). **Enmienda por ítem (2026-12-09):** los umbrales antifraude se configuran desde el **Admin** (`fraud_settings`, pantalla CFG/AC-CFG-7) — **nunca por env**.
- Migraciones nuevas: no hay.

---

Checkpoint DEV: **PENDIENTE de re-sello** — la enmienda 7 (2026-12-10) cambió el cuerpo e invalidó el sello `sha256:312ffa15809c`. Re-sella **solo el DEV** con `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/storefront`.


📚 Referencias cargadas: constitution-codigo.mdc, constitution-fases.mdc, frontend-layers.mdc, specs/storefront/explore.md, specs/checkout/spec.md, specs/pagos/spec.md, specs/entrega-chat/spec.md, specs/cuenta/spec.md, src/lib/errors/codes.ts, src/features/checkout/lib/{create-order,ports,order-access,rate-limit,method-matrix}.ts, src/features/payments/lib/{start-payment,create-payment,qr-bob}.ts, db/migrations/{0001_baseline,0004_checkout,0005_pagos}.sql, node_modules/next/dist/docs/01-app/01-getting-started/16-proxy.md, src/lib/account/dto/types.ts, src/lib/account/queries/account-summary.ts, src/app/api/orders/[token]/link/route.ts (enmienda 7)

## Enmiendas (reconciliación 2026-12-14)

> Se registran las enmiendas ya descritas por `specs/paginas-html` y `specs/home-editable` (R8), sin agregar contrato nuevo. Re-sello autorizado por escrito por el dev.

| Origen | Sección / línea afectada | Enmienda |
|---|---|---|
| `specs/paginas-html` | `:86-105`, `:220` | Ruta pública nueva `/{slug}`; coherencia de rutas y matcher de `proxy.ts` para `/admin-preview`. |
| `specs/home-editable` | `src/proxy.ts` | `src/proxy.ts` suma `/` (home) al `no-store` (o el test HTTP/RSC demuestra que no se cachea); sin otros cambios en `/pedido`/checkout. |

Aprobado por dev: 2026-12-14 sha256:4f5dfd15b491
