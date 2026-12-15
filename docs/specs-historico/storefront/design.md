# Design — Storefront (camino de venta real)

> Base: `specs/storefront/spec.md` (checkpoint APROBADO — sello 2026-12-09) + `specs/storefront/explore.md` (riesgo ALTO).
> **Gate sin sellar.** Este documento no autoriza apply.
> Runtime: **Next.js 16.4.6** self-hosted (`output: "standalone"`, `cacheComponents: true`). Next 16 renombró `middleware` a **`proxy`** (verificado en `node_modules/next/dist/docs/01-app/01-getting-started/16-proxy.md:12-14`); este diseño usa `src/proxy.ts`.
>
> **Enmienda 3 (2026-12-08):** rutas de pago corregidas (§5, §5.1, §7: método en `/checkout/pago` **sin token**); borde **descarta** (`strip`) los campos prohibidos — superseded por enmienda 4 (§3.1, §10); carrito sin moneda (§3.3); IP por helper (§4.2, AC-SF-28); semántica de fallo de pago (§4.3.6, AC-SF-30); DTO de entrega por puerto, sin lector duplicado (§2, §4.4); `qr_payload` de `qr_bob` **todavía no** existe en Pagos (V5) → T13 vigente.

## 1. Enfoque y alternativa descartada

**Enfoque elegido: cablear la lib real detrás de Route Handlers + carrito cliente con contrato propio.**

- El núcleo de dinero no se reescribe: `createOrder`, `startPaymentInTx`, `confirmPayment`, `getOrderByAccessToken`, `recover/claim/link` ya existen y tienen tests nivel 3. La feature agrega **borde HTTP**, **quote de lectura**, **carrito real**, **lectura de pedido** y **copy/moneda**.
- **Alternativa descartada: Server Actions.** El repo tiene un solo patrón de borde con `PoolClient` + `toProblemResponse` + headers (webhooks, cron). Las actions obligarían a un segundo contrato de error (`toActionError`), no permiten fijar `Cache-Control`/`Retry-After` y no encajan con el token en URL (que exige `referrer-policy`). Costo de la elegida: exponer rutas públicas → rate limit + validación obligatorios (ya especificado).
- **Alternativa descartada: carrito server-side.** El dev eligió cliente. Mantengo un puerto `CartStore` para que el cambio futuro sea de un adaptador, no de las pantallas (reversibilidad en `spec.md` D1).

## 2. Capas afectadas (rol por archivo — Next.js)

| Archivo | Rol | Responsabilidad |
|---|---|---|
| `src/app/api/orders/route.ts` | Controller | Parsear/validar request, leer sesión, rate limit, delegar en `createOrder`, traducir a `{data}` / RFC 9457 |
| `src/app/api/orders/quote/route.ts` | Controller | Validar, delegar en `quoteOrder`, responder totales de solo lectura |
| `src/app/api/orders/recover/route.ts` | Controller | Turnstile + RL, delegar en `recoverOrdersByGuestEmail` |
| `src/app/api/orders/[token]/route.ts` | Controller | `GET` estado: orden + pago + ítems (allowlist) |
| `src/app/api/orders/[token]/payment/route.ts` | Controller | Iniciar/reintentar pago |
| `src/app/api/orders/[token]/claim/route.ts` | Controller | Delegar en `claimOrderIssue` |
| `src/app/api/orders/[token]/link/route.ts` | Controller | Delegar en `linkGuestOrderToUser` (fail-closed) |
| `src/features/checkout/lib/contract.ts` | Contrato | Schemas Zod compartidos por controllers y clientes de UI (fuente única del shape) |
| `src/features/checkout/lib/quote-order.ts` | Use case (server-only) | Resolver precio/FX por línea sin escribir; total del servidor |
| `src/features/checkout/lib/order-payment.ts` | Use case (server-only) | Reintentar/iniciar pago de un pedido existente, idempotente por pago abierto |
| `src/features/checkout/lib/order-read.ts` | Use case (server-only) | Componer `order + payment + items` desde el token (allowlist) |
| `src/features/checkout/lib/checkout-error-copy.ts` | Presentación (catálogo) | Código → copy español + acción sugerida |
| `src/features/cart-view/lib/cart-state.ts` | Dominio puro | Parse/serialize versionado, add/remove/qty, totales estimados, mapeo a `CreateOrderLineInput` |
| `src/features/cart-view/lib/cart-storage.ts` | Adaptador | `localStorage` con guardas (SSR, cuota, JSON inválido) |
| `src/features/cart-view/lib/cart-store.ts` | Estado cliente | `useSyncExternalStore` + hook `useCart` |
| `src/features/cart-view/lib/method-id-map.ts` | Contrato UI↔backend | `binance-pay`→`binance_pay`, `qr-boliviano`→`qr_bob`, `wallet`→`wallet` |
| `src/features/entrega/ports/order-delivery-view-port.ts` | Puerto (server-only, **existente en `main`**) | Puerto **real** de Entrega (`getOrderDeliveryView(input): Promise<OrderDeliveryViewDTO>`), ya commiteado — enmienda 5 (B4): Storefront **lo importa y consume**; no se crea `order-delivery-view-port.ts` en `order-confirmation/` ni stub de DTO |
| `src/features/order-confirmation/lib/order-status-copy.ts` | Dominio puro | 6 estados → copy + variante visual |
| `src/features/order-confirmation/lib/expiry-countdown.ts` | Dominio puro | `expires_at` + `nowMs` → segundos restantes (sin `Date.now()`) |
| `src/proxy.ts` | Borde de transporte | `no-store` + `no-referrer` en `/pedido/:path*`, `/checkout/pago/:path*`, `/api/orders/:path*` + rutas con token de Cuenta. **Único mecanismo** (AC-SF-18) |
| `src/lib/net/client-ip.ts` | Infra (server-only) | `resolveClientIp(request)`: hop confiable, `isIP`, fail-closed (AC-SF-28) |
| `src/features/payments/lib/start-payment.ts` | Adapter (Pagos) | Añadir persistencia de `qr_payload`/`provider_ref` para `qr_bob` (manual v1). **Sigue vigente: hoy no persiste** (V5) |
| `src/lib/currency/money.ts` | Presentación (fuente única) | Formateo BOB/USD; **no** se crea otro formateador |

## 3. Contratos

### 3.1 Request/response (Zod 4.6.7 — `z.uuid()`, `z.email()` verificados en `node_modules/zod/v4/classic/schemas.d.ts:198`)

```ts
// src/features/checkout/lib/contract.ts
export const cartLineSchema = z.object({
  variantId: z.uuid(),
  quantity: z.number().int().min(1).max(10),
  inputData: z.record(z.string(), z.string().max(500)).optional(),
});

export const quoteRequestSchema = z.object({
  lines: z.array(cartLineSchema).min(1).max(20),
  currency: z.enum(["BOB", "USD"]),
});

export const createOrderRequestSchema = quoteRequestSchema.extend({
  methodCode: z.enum(["qr_bob", "wallet", "binance_pay"]),
  guestEmail: z.email().max(254),   // OBLIGATORIO (enmienda 6): ck_order_buyer + contacto de reembolso
  captchaToken: z.string().max(2048).optional(),
});

export const recoverRequestSchema = z.object({
  email: z.email().max(254),
  captchaToken: z.string().max(2048).optional(),
});
```

- El body **nunca** admite `total`, `unitPrice`, `priceAudience`, `role`, `userId` ni `clientQuoted*`: los objetos de request son `z.object` **sin** `.strict()`, así que los campos desconocidos se **descartan** (`strip`, comportamiento por defecto de Zod) y el request sigue. Ignorar ≠ aceptar: el valor nunca llega a `createOrder`, que recalcula todo en servidor (`create-order.ts:68-70`). **Una sola prueba** (AC-SF-03): `POST /api/orders` con `total`/`clientQuotedTotal` manipulados ⇒ `201` y `orders.total` es el del servidor. Rechazar con `422` quedó **descartado** (enmienda 4): un campo de más no debe tumbar una venta.
- `inputData` se valida no secreto y acotado (≤10 claves, key ≤40, value ≤500, ≤4 KiB serializado, sin `<`/`>` ni control) antes de llegar a `createOrder`, que lo persiste en `order_items.input_data` (jsonb) dentro de su TX (`create-order.ts:334-360`). Nunca se loguea ni se devuelve en el DTO (AC-SF-29).
- Éxito: `{ data: ... }` (constitución → API). Error: `application/problem+json` con `code` + `correlationId` (`toProblemResponse`).

### 3.2 Respuestas

```ts
// POST /api/orders → 201
{ data: CreateOrderResult }          // ya definido en create-order.ts:73-84

// POST /api/orders/quote → 200
{ data: {
    currency: "BOB" | "USD";
    subtotal: string; total: string; fxRateToBob: string;
    lines: Array<
      | { variantId: string; status: "priced"; unitPrice: string; lineTotal: string }
      | { variantId: string; status: "unavailable"; code: "VARIANT_UNAVAILABLE" | "VARIANT_PRICE_INCOMPLETE" | "PRICE_CURRENCY_INVALID" }
    >;
} }

// GET /api/orders/[token] → 200
{ data: {
    order: { publicCode: string; status: OrderStatus; currency: "BOB" | "USD";
             total: string; expiresAt: string | null; updatedAt: string };
    payment: null | { paymentId: string; methodCode: "qr_bob" | "wallet" | "binance_pay";
                      status: "created" | "pending" | "confirmed" | "failed" | "expired" | "mismatch";
                      currency: "BOB" | "USD"; amountExpected: string; amountBob: string;
                      expiresAt: string | null; displayPayload: string | null; checkoutUrl: string | null };
    items: OrderDeliveryViewDTO["items"]; // dueño: Entrega (spec/design de entrega-chat); se lee por OrderDeliveryViewPort
} }
```

`OrderStatus` = unión de los 6 valores del CHECK de `orders.status` (`0001_baseline.sql:284-285`). **No** se expone `orderId`, `guestEmail`, `userId`, `access_token_hash` ni ids de `stock_units`.

### 3.3 Carrito (contrato de almacenamiento)

```ts
// src/features/cart-view/lib/cart-state.ts
export type CartDisplay = {
  productTitle: string; variantName: string; imageUrl: string;
  unitPriceAmount: string;   // decimal string del servidor; SOLO display
};
export type CartLine = {
  variantId: string; quantity: number;
  inputData: Record<string, string>;
  display: CartDisplay;
};
export type CartState = {
  version: 1;
  // SIN moneda: se resuelve en quote/create con la cookie del selector (D1, enmienda 3)
  lines: CartLine[];
  updatedAt: string;
};
```

- `CART_STORAGE_KEY = "pnx.cart.v1"`, `MAX_LINES = 20`, `MAX_QTY_PER_LINE = 10`.
- `readCartState(raw: string | null): CartState` **nunca lanza**: JSON inválido, versión distinta (incluida una v1 vieja con `currency`), línea sin `variantId` o cantidad inválida → estado vacío. Una v1 con `currency` se **migra descartando** ese campo (no rompe el carrito del usuario).
- La moneda entra como parámetro en el quote (`currency` del body) y la decide el mismo helper de cookie que el catálogo (`read-currency.ts`); cambiar el selector dispara un re-quote sin tocar `lines`. No hay "vaciar y cambiar".
- `toCreateOrderLines(state): CreateOrderLineInput[]` devuelve **solo** `variantId`, `quantity`, `inputData` — el precio no cruza la frontera y la moneda viaja como campo del request, no del ítem.

## 4. Dónde vive cada lógica

### 4.1 Quote (solo lectura)

`quoteOrder(deps, input)`:
1. `audienceFor`/`buyerTypeOf` (mismas funciones que `create-order-party.ts`) para resolver audiencia.
2. Por línea: `resolveUnitPrice(...)` con la moneda pedida. Si el resolver lanza `VARIANT_UNAVAILABLE`/`VARIANT_PRICE_INCOMPLETE`/`PRICE_CURRENCY_INVALID`, esa línea se marca `unavailable` (no tumba el quote).
3. `loadLatestUsdToBobRate` → si no hay tasa vigente, `FX_RATE_MISSING` (503, sin filas).
4. Totales con `addLineToSubtotal` + `totalFromSubtotalCents` (mismos helpers que `createOrder`, evita divergencia).
5. **No** reserva stock y **no** promete stock: `INSUFFICIENT_STOCK` recién aparece en create (declarado en spec).

### 4.2 Create order (borde)

`POST /api/orders`:
1. IP con `resolveClientIp(request)` (AC-SF-28: hop confiable desde la derecha + `isIP`; **nunca** `x-forwarded-for` crudo); `assertRateLimit(CHECKOUT_RL.createIp(ip))`.
2. `Idempotency-Key` requerido (1–128 chars) → si falta, `VALIDATION_FAILED`.
3. `createOrderRequestSchema.safeParse(body)` → fallo = `VALIDATION_FAILED` con `fields`.
4. `getSession()` (dependencia Acceso).
5. Deps: `getPool()`, `createStartPaymentPort({ pool })`, `createTurnstileCaptchaPort()`; `correlationId` de `newCorrelationId()`.
6. **Sin TX propia**: `createOrder` ya abre/cierra la suya y llama StartPayment **post-commit**. El controller no hace `BEGIN`.
7. `201` con `CreateOrderResult` y `Cache-Control: no-store`.

`idempotencyKey` se propaga tal cual; el hash del body lo hace `hashIdempotencyRequest` (ya existente).

### 4.3 Start/retry payment

`POST /api/orders/[token]/payment` — se dispara desde `/pedido/[token]` (botón "Reintentar pago" cuando `status='pending_payment'`) o desde la pantalla de QR vencido; **no** desde `/checkout/pago` (ya no tiene token):
1. Resolver orden por token (`getOrderByAccessToken`) → si no existe, `ORDER_NOT_FOUND`.
2. `assertRateLimit(CHECKOUT_RL.pollIp(ip))` (reintento barato, misma ventana que el poll).
3. `startOrderPayment({ pool, token, methodCode, correlationId })`:
   - `BEGIN`; `SELECT ... FROM orders WHERE id = $1 FOR UPDATE`; si `status <> 'pending_payment'` → `ORDER_NOT_PAYABLE`.
   - Buscar pago abierto (`status IN ('created','pending')`). Si existe → **devolverlo** (idempotente; `uq_payments_one_open` ya lo garantiza).
   - Sin pago abierto → `startPaymentInTx(client, command)` (misma TX).
   - `COMMIT`.
4. `qr_bob`: **falta implementarlo en Pagos** (V5: `start-payment.ts` solo trata `binance_pay`; `createPayment` devuelve `providerRef: null`, no escribe `qr_payload`). T13 agrega en `startPaymentInTx`: `ManualQrBobAdapter.createPaymentIntent({paymentId, amountBob})` → `UPDATE payments SET qr_payload=$2, provider_ref=$3, updated_at=now()`. Payload determinístico, sin proveedor. AC de cierre: la suite `test:pagos` y `mutation:pagos` siguen verdes (diff mínimo, sin tocar binance/wallet).
5. `binance_pay`: `checkout_url` ya se persiste (`start-payment.ts:90-109`); se devuelve al cliente.
6. **Semántica de fallo (sin ambigüedad, AC-SF-30):**
   - `POST /api/orders`: `createOrder` tuvo éxito pero `startPayment.ok=false` ⇒ **`201`** con `{ data: { ..., startPayment: { ok: false, code } } }`; la orden queda `pending_payment` y el usuario reintenta. No es 502: el pedido existe y es recuperable.
   - `POST /api/orders/[token]/payment`: `PAYMENT_METHOD_DISABLED` ⇒ `422`; fallo no-tipado del proveedor ⇒ **`502 START_PAYMENT_FAILED`**; en ambos la orden queda `pending_payment` (invariante de recovery).

### 4.4 Lectura de pedido

`GET /api/orders/[token]`:
1. `assertRateLimit(CHECKOUT_RL.pollIp(ip))`.
2. `getOrderByAccessToken(pool, token)` → `ORDER_NOT_FOUND` genérico (mismo código si no existe o el hash no verifica).
3. Pago: última fila de `payments` del `order_id` por `created_at DESC` (allowlist).
4. Ítems: **los provee Entrega por su puerto real** `src/features/entrega/ports/order-delivery-view-port.ts` (`getOrderDeliveryView`, enmienda 5/B4: ya existe en `main`, implementado por `get-order-delivery-view.ts`, dueño del query y del `OrderDeliveryViewDTO`). Storefront **lo importa y consume**; no crea puerto propio ni stub, no consulta `order_items` para armar el DTO ni reimplementa la allowlist; en tests usa un adapter de test del tipo del puerto con `content: null`. Si el acceso no está autorizado para revelar, `content` es `null` y el ítem conserva `fulfillmentStatus` (nunca se inventa contenido).
5. `Cache-Control: no-store` + `Referrer-Policy: no-referrer` (también por `proxy.ts`).

### 4.5 Recover / claim / link

- `recover`: Turnstile (misma `CaptchaPort`) → `assertRateLimit(CHECKOUT_RL.recoverIp(ip))` → `recoverOrdersByGuestEmail` → `200` con lista (posiblemente vacía).
- `claim`: sesión o `{ guestEmail }` del body; `assertRateLimit(CHECKOUT_RL.claimIp(ip))` → `claimOrderIssue` → `{ conversationId }`. **Email incorrecto / pedido ajeno / inexistente → `404 ORDER_NOT_FOUND`** (el código real: `order-access.ts:176-187`; sin filtrar existencia). `GUEST_EMAIL_MISMATCH` no se usa en este endpoint.
- `link`: sin sesión → `UNAUTHENTICATED`; sesión → `assertRateLimit(CHECKOUT_RL.linkUser(userId))` → `linkGuestOrderToUser({ emailVerified: false })` → `EMAIL_NOT_VERIFIED` (fail-closed hasta Acceso).

## 5. Frontend — composición y estado

| Pantalla | Ruta | Datos | Estado |
|---|---|---|---|
| Carrito | `/carrito` | `useCart()` (cliente) | local; precios **estimados** rotulados |
| Checkout | `/checkout` | `useCheckoutQuote()` → `POST /api/orders/quote` | estimado → total del servidor |
| Pago / método | `/checkout/pago` (**sin token**) | quote + `POST /api/orders` | elige método, email invitado + Turnstile; crea el pedido |
| QR | `/checkout/pago/[token]/qr` | `GET /api/orders/[token]` + `payment` | countdown desde `payment.expires_at` |
| Pedido | `/pedido/[token]` | RSC inicial + poll `GET` cada 5 s | estado real |

- **Hidratación:** `useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)` con `getServerSnapshot = () => null`; el primer render muestra esqueleto/vacío y el estado llega en `useEffect`-equivalente del store. Cero `localStorage` en render inicial (evita mismatch, AC-SF-04).
- **Facade de datos:** componentes no hacen `fetch`; hooks (`use-checkout-quote`, `use-order-status`) encapsulan la llamada y exponen `{data, error, isLoading}`. El shape se valida con el **mismo** `contract.ts` (contract test).
- **Errores:** todo `code` de la respuesta se traduce con `checkout-error-copy.ts`; nunca se muestra `detail` crudo.
- **Método → id real:** `method-id-map.ts` en el borde de la UI; el backend solo acepta `binance_pay|qr_bob|wallet`.
- **Conformidad visual:** modo **conformidad elevada** (hay UI previa). Se extienden los componentes existentes (`PurchaseBox`, `PurchaseBottomBar`, `CartItem`, `PaymentMethodStep`, `QrCodeDisplay`, `StatusBanner`) usando los tokens actuales. Antes de tocar cada uno, leer y citar el token/estado vigente (regla `frontend-layers.mdc`). Prohibido introducir colores/spacing literales.

### 5.1 Rutas

- `/checkout/pago` queda **sin token**: es la pantalla de método + email invitado + Turnstile + `handleCheckout` (acá nace el pedido). No puede tener token porque todavía no existe.
- Con token **solo** queda `/checkout/pago/[token]/qr` (vista del QR, lee `payment` del pedido). **Se elimina** `/checkout/pago/[token]` como pantalla de selección de método; ningún enlace la referencia (AC-SF-31).
- Destino post-`201`: `qr_bob` → `/checkout/pago/[token]/qr`; `binance_pay` → `checkout_url`; `wallet` → `/pedido/[token]`.
- `/pedido/[id]` se renombra a `/pedido/[token]` (mismo path real, cambia el nombre del segmento y desaparece la rama mock por longitud).
- `/pedido/{slug}` deja de existir como destino: el CTA del PDP hace `addLine()` + `router.push("/carrito")`.

## 6. Límites de transacción (Unit of Work)

| Operación | Límite | Quién lo abre |
|---|---|---|
| Create order | 1 TX: orden + ítems + stock + idempotency + jobs; StartPayment **post-commit** | `createOrder` (existente) |
| Start/retry payment | 1 TX: lock de orden + `payments` (+ `qr_payload`) | `startOrderPayment` (nuevo) |
| Confirm payment / webhook / cron | Ya definidos por Pagos | sin cambios |
| Quote / read / recover / claim / link | Sin TX multi-statement (claim resuelve la carrera con `23505`, ya implementado) | — |

## 7. Flujo feliz y errores de negocio

```
PDP ──addLine──> localStorage ──/carrito──> /checkout ──quote (cookie moneda)──> total servidor
                                                    │
                              /checkout/pago (SIN token): método + email + captcha
                                                    ▼
                                      POST /api/orders (Idempotency-Key)
                         201 { orderId, accessToken, total, startPayment }
                              │ startPayment.ok=false → 201, orden pending_payment
                              ▼
            ┌─────────────────┼──────────────────────────┐
     qr_bob ▼          binance_pay ▼                wallet ▼
 /checkout/pago/[token]/qr   checkout_url          /pedido/[token]
   (admin confirma)      (externo, vuelve)      (pagado o pending reintenta)
            └─────────────────┴──────────────────────────┘
                                                    ▼
                       poll GET /api/orders/[token] cada 5 s ──> paid
                                                    ▼
                                    /pedido/[token] (6 estados + ítems)
```

| Punto | Error de negocio | Respuesta |
|---|---|---|
| Body inválido / sin `Idempotency-Key` | `VALIDATION_FAILED` | 422 + `fields` |
| Captcha invitado | `CAPTCHA_FAILED` | 422 |
| Moneda×método / wallet invitado | `CURRENCY_METHOD_MISMATCH` / `WALLET_NOT_FOR_GUEST` | 422 |
| Variante caída / sin stock | `VARIANT_UNAVAILABLE` / `INSUFFICIENT_STOCK` | 409 |
| Reintento con otro carrito | `IDEMPOTENCY_CONFLICT` | 409 |
| Sin tasa FX | `FX_RATE_MISSING` | 503 |
| Proveedor caído | `START_PAYMENT_FAILED` (orden queda `pending_payment`) | 502 |
| Método sin credenciales | `PAYMENT_METHOD_DISABLED` | 422 |
| Pedido no pagable / no existe | `ORDER_NOT_PAYABLE` 409 / `ORDER_NOT_FOUND` 404 | — |

## 8. Testing — mapa por capa

| Unidad | Nivel | Archivo |
|---|---|---|
| `cart-state` (parse/serialize/totales/mapeo) | 2 | `tests/storefront/cart-state.test.ts` |
| `cart-storage` (Guardas SSR/cuota) | 2 | `tests/storefront/cart-storage.test.ts` |
| `quote-order` (solo lectura, FX fail-closed, línea caída) | 3 | `tests/storefront/quote-order.test.ts` |
| Controllers create/quote (Zod, idempotencia, captcha, RL, matriz) | 3 | `tests/storefront/api-orders.test.ts` |
| `order-payment` (reintento idempotente, qr_payload, disabled) | 3 | `tests/storefront/order-payment.test.ts` |
| `order-read` + DTO allowlist | 3 | `tests/storefront/order-read.test.ts` |
| `OrderDeliveryViewPort` **real de Entrega** (`src/features/entrega/ports/order-delivery-view-port.ts`, enmienda 5/B4); adapter de test con `content: null`; allowlist del DTO ajeno | 3 | `tests/storefront/order-delivery-port.test.ts` |
| `resolveClientIp` (hop confiable, spoofing, ausencia) | 2 | `tests/storefront/client-ip.test.ts` |
| `recover/claim/link` borde (IDOR, captcha, RL) | 3 | `tests/storefront/order-access-api.test.ts` |
| `order-status-copy`, `checkout-error-copy` (cobertura total) | 2 | `tests/storefront/copy.test.ts` |
| `expiry-countdown` (reloj inyectado) | 2 | `tests/storefront/expiry-countdown.test.ts` |
| Formateador único | 2 | `tests/storefront/money.test.ts` |
| Headers `proxy` | 3 | `tests/storefront/headers.test.ts` |
| Panel de pedido (poll fake) | 1 | smoke en `tests/storefront/pedido-smoke.test.tsx` |

- Suite: `scripts/run-storefront-tests.mjs` → levanta el harness PG local existente (`scripts/pg-test-harness.mjs`, puerto canónico **5433**), corre migraciones y ejecuta los tests; teardown garantizado. `npm run test:storefront`.
- Segundo eje: concurrencia (5 creates mismo key → 1 orden), contrato (mismo `contract.ts` en route y hook), tiempo (countdown con `nowMs`), invariantes (total = suma de líneas; nunca precio de cliente).
- Mutation: `tests/storefront/stryker.config.json` sobre `cart-state.ts`, `method-id-map.ts`, `order-status-copy.ts`, `checkout-error-copy.ts`, `expiry-countdown.ts`; `scripts/run-storefront-mutation.mjs`; `break: 100`.

## 9. Entrega escalonada (riesgo ALTO — nada big-bang)

Cada unidad deja el sistema funcionando y es revertible por sí sola:

1. **U1 Contratos + copy + formateador** (sin superficie nueva) → revert: borrar archivos.
2. **U2 Carrito cliente** (no escribe server) → revert: la UI vuelve a mock.
3. **U3 Quote + `/checkout` real** (solo lectura) → revert: `/checkout` vuelve al mock.
4. **U4 Create order + start payment** (superficie pública, detrás de la UI nueva) → revert por unidad: borrar rutas; las órdenes creadas quedan y expiran por TTL (no se borran datos).
5. **U5 `/checkout/pago` (método, sin token) + `/checkout/pago/[token]/qr` real** → revert: UI anterior.
6. **U6 `/pedido/[token]` real + headers + poll** → revert: la página cae a `OrderNotFound`, sin fugas.
7. **U7 recover/claim/link + CTA PDP** → revert: CTA vuelve a enlace neutro.
8. **U8 Testing/mutation/docs/STATUS.**

Rollback de datos: **no hay migraciones**; lo único persistente son pedidos/pagos reales, que se resuelven con expiración (`ORDER_PENDING_TTL_MS`) y no se borran.

## 10. Riesgos del diseño y mitigaciones

| Riesgo | Mitigación |
|---|---|
| Divergencia quote ↔ create | Mismos helpers puros + contract test que compara quote y total de la orden creada con el mismo carrito |
| Doble submit | `Idempotency-Key` + `uq_payments_one_open` + test de concurrencia |
| Precio del cliente usado por error | Zod `strip` descarta los campos desconocidos (sin `.strict()`); `createOrder` recalcula desde el servidor y `clientQuoted*` se ignora (`create-order.ts:68-70`); **un solo test**: body con `total` manipulado ⇒ `orders.total` del servidor |
| IP spoofeada en `x-forwarded-for` | `resolveClientIp` toma el hop confiable desde la derecha + `isIP`; rate limit/antifraude no confían en el valor izquierdo (AC-SF-28) |
| `Cache-Control` pisado por Next | Test HTTP de AC-SF-18 sobre HTML y RSC; fallback documentado a `headers()` de `next.config.ts` |
| Pagos sin `qr_payload` propio | T13 lo persiste; sin eso el QR no tiene payload y AC-SF-12 falla (test de Pagos) |
| Token filtrado por Referer/analytics | `proxy.ts` con `no-referrer` + `no-store`; token en segmento; nunca en query |
| `localStorage` indisponible | `cart-storage` con try/catch → carrito vacío; la compra sigue funcionando |
| Pago abierto bloquea reintento | `startOrderPayment` devuelve el pago abierto en vez de crear otro |
| `qr_bob` sin proveedor | Se persiste `qr_payload` manual y el copy dice que un admin confirma; sin promesa de detección |
| Rate limit duplicado (`lib/rate-limit/memory-rate-limit.ts` y `features/checkout/lib/rate-limit.ts`) | **No se unifica** en esta feature (cambio no pedido); se usa el de checkout (ya tiene los límites de la spec) y se registra como deuda |

## 11. Versionado / contratos externos

- No hay contrato público previo: estas rutas nacen en `v1` implícita (sin prefijo `/api/v1`, siguiendo el repo).
- `CreateOrderResult` pasa a ser contrato consumido por la UI: cualquier cambio futuro es BREAKING → expand-contract.
- Sin migraciones, sin bump de versión de paquete.

---

📚 Referencias cargadas: constitution-codigo.mdc, constitution-fases.mdc, patterns-by-layer.mdc, frontend-layers.mdc, specs/storefront/{explore,spec}.md, specs/entrega-chat/{spec,design}.md, specs/admin/spec.md, specs/cuenta/spec.md, specs/checkout/spec.md, src/features/checkout/lib/{create-order,ports,order-access,rate-limit,method-matrix,idempotency}.ts, src/features/payments/lib/{start-payment,create-payment,qr-bob}.ts, src/lib/errors/{codes,problem}.ts, src/lib/currency/money.ts, db/migrations/0001_baseline.sql, node_modules/next/dist/docs/01-app/01-getting-started/16-proxy.md, node_modules/zod/v4/classic/schemas.d.ts
