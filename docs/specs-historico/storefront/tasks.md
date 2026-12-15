# Tasks — Storefront (camino de venta real)

> Base: `specs/storefront/{spec,design}.md`. **Apply autorizado a partir del sello 2026-12-09** (`Aprobado por dev` en `spec.md`); el checkpoint de design se ejecuta en su sesión de apply.
> Un solo escritor. Una unidad = un commit por pathspec (`git add <paths>` + `git commit -m "..."`). Sin `--no-verify`, sin trailers de IA.
> Antes de tocar cada componente existente: leer y citar el token/estado vigente (`frontend-layers.mdc` → conformidad).

## Convenciones de verificación

| Comando | Qué prueba |
|---|---|
| `npx tsc --noEmit` | tipos |
| `npm run lint` | estilo |
| `npm run sdd:arch` | dependency-cruiser |
| `npm run test:storefront` | suite nueva (unit + PG local :5433) |
| `npm run mutation:storefront` | Stryker acotado (break 100) |

---

## U0 — Contrato y catálogo de copy (sin superficie)

- [ ] **T1 — Schemas compartidos.** Crear `src/features/checkout/lib/contract.ts` con `cartLineSchema`, `quoteRequestSchema`, `createOrderRequestSchema`, `recoverRequestSchema` y los tipos de respuesta (`QuoteResult`, `OrderStateView`). Zod 4: `z.uuid()`, `z.email()`; objetos de request **sin `.strict()`** — los campos desconocidos se descartan (`strip`) y el request sigue (enmienda 4). **Enmienda 6:** `guestEmail` **obligatorio** en `createOrderRequestSchema` (invitado sin email ⇒ `VALIDATION_FAILED` inline; AC-SF-32). **AC:** AC-SF-07, AC-SF-24 (base), AC-SF-32.
  - Verifica: `npx tsc --noEmit`; test de parseo (campos extra `total`/`role`/`clientQuotedTotal` **descartados**, no rechazados: el objeto resultante no los contiene; invitado sin `guestEmail` ⇒ error).
- [ ] **T2 — Catálogo de copy de errores.** Crear `src/features/checkout/lib/checkout-error-copy.ts` con los 22 códigos de la tabla de `spec.md` (title + acción + severidad), siguiendo `src/features/product-detail/lib/catalog-error-copy.ts`. **Enmienda 6:** incluir los códigos de reembolso por ítem `REFUND_ITEM_NOT_IN_ORDER` / `REFUND_ITEM_ALREADY_ACTIVE` / `REFUND_EXCEEDS_ITEM_PAID` (copy español, severidad inline; AC-SF-33). **AC:** AC-SF-24, AC-SF-33.
  - Verifica: test que recorre la lista de códigos y falla si falta uno.
- [ ] **T3 — Mapeo de ids de método.** Crear `src/features/cart-view/lib/method-id-map.ts` (`binance-pay`→`binance_pay`, `qr-boliviano`→`qr_bob`, `wallet`→`wallet`, y la inversa para display). **AC:** AC-SF-11.
  - Verifica: test de ida y vuelta + rechazo de ids desconocidos.

**Commit U0** — pathspec: `src/features/checkout/lib/contract.ts`, `src/features/checkout/lib/checkout-error-copy.ts`, `src/features/cart-view/lib/method-id-map.ts`, `tests/storefront/`.

---

## U1 — Formateador único de moneda

- [ ] **T4 — Quitar el default USD.** `src/features/product-detail/lib/format-variant-price.ts`: `formatVariantPrice(cents, currency)` con moneda obligatoria; borrar el comentario que justifica el default. **AC:** AC-SF-23.
  - Verifica: `npx tsc --noEmit` (el compilador enumera los 22 call sites).
- [ ] **T5 — Migrar el camino de venta.** Pasar la moneda real en carrito (`cart-item.tsx`, `order-summary.tsx`, `cart-bottom-bar.tsx`), checkout (`checkout-order-summary.tsx`), pago/QR (`payment-details.tsx`) y pedido (`order-info-bar.tsx`), usando `src/lib/currency/money.ts`. Eliminar `formatBs`/`formatUsdFace`/`formatUsdtFromBs` de esas vistas (cuenta/giftcards quedan fuera del camino de venta). **AC:** AC-SF-23.
  - Verifica: `rg "formatBs|formatUsdFace|formatUsdtFromBs" "src/app/(shop)/(carrito|checkout|pedido)"` → 0; `npm run test:storefront` (test de money).

**Commit U1** — pathspec: `src/lib/currency/`, `src/features/product-detail/lib/format-variant-price.ts`, `src/features/cart-view/`, `src/features/checkout/components/`, `src/features/order-confirmation/components/`, `tests/storefront/money.test.ts`.

---

## U2 — Carrito cliente

- [ ] **T6 — Estado puro.** `src/features/cart-view/lib/cart-state.ts`: `CartState` v1 **sin moneda** (`lines` = `variantId` + `quantity` + `inputData` + `display`), `readCartState` (nunca lanza; migra v1 con `currency` descartándolo), `addLine`, `removeLine`, `setQuantity` (tope 10), `clear`, `toCreateOrderLines`, `estimateTotals` (centavos desde `unitPriceAmount`, **solo display**). **Sin** `shouldPromptCurrencyChange` y sin modal de "vaciar y cambiar". **AC:** AC-SF-01, AC-SF-02, AC-SF-03 (lado cliente).
- [ ] **T7 — Adaptador y store.** `cart-storage.ts` (guardas SSR/cuota/JSON) + `cart-store.ts` (`useSyncExternalStore`, `getServerSnapshot = () => null`) + hook `use-cart.ts`. **AC:** AC-SF-04.
- [ ] **T8 — Cablear pantallas.** `/carrito` lee del store (sin `cartViewMocks`), badge/contador en el header, estado vacío y "precio estimado" visible. **AC:** AC-SF-01, AC-SF-03.
  - Verifica: `tests/storefront/cart-state.test.ts`, `cart-storage.test.ts`; smoke manual de recarga y de segundo tab.

**Commit U2** — pathspec: `src/features/cart-view/`, `src/app/(shop)/carrito/`, `data/cart-view*`, `tests/storefront/cart-*.test.ts`.

---

## U3 — Quote y `/checkout` real

- [ ] **T9 — Use case de quote.** `src/features/checkout/lib/quote-order.ts` reusando `resolveUnitPrice`, `loadLatestUsdToBobRate`, `addLineToSubtotal`, `totalFromSubtotalCents`; líneas caídas → `status:"unavailable"`; FX ausente → `FX_RATE_MISSING`. **AC:** AC-SF-05, AC-SF-06.
- [ ] **T10 — Route handler.** `src/app/api/orders/quote/route.ts`: Zod, rate limit (regla nueva `QUOTE` 30/min IP en `src/features/checkout/lib/rate-limit.ts`), `{data}` / problem+json, `no-store`. **AC:** AC-SF-05, AC-SF-10 (lado quote).
- [ ] **T11 — `/checkout` real.** Reemplazar mocks: ítems del store, email de sesión real (`getSession()`), sin `MOCK_IS_LOGGED_IN`, total del quote (moneda = cookie del selector), líneas no disponibles accionables, "Continuar" navega a `/checkout/pago` (**sin token**: el pedido nace ahí al elegir método). **AC:** AC-SF-05, AC-SF-25.
  - Verifica: `tests/storefront/quote-order.test.ts` (conteos de tablas antes/después) + smoke.

**Commit U3** — pathspec: `src/features/checkout/lib/quote-order.ts`, `src/features/checkout/lib/rate-limit.ts`, `src/app/api/orders/quote/`, `src/app/(shop)/checkout/page.tsx`, `src/features/checkout/components/checkout-view-client.tsx`, `tests/storefront/quote-order.test.ts`.

---

## U4 — Create order y start payment (borde de dinero)

- [ ] **T12 — `POST /api/orders`.** `src/app/api/orders/route.ts`: `Idempotency-Key` obligatorio, Zod `strip` (sin `.strict()`: el campo desconocido se descarta, enmienda 4), `getSession()`, `CHECKOUT_RL.createIp(resolveClientIp(req))`, deps (`getPool`, `createStartPaymentPort`, `createTurnstileCaptchaPort`), `201 {data: CreateOrderResult}` con `startPayment:{ok:false,code}` cuando el proveedor falla (pedido queda `pending_payment`), problem+json; **sin** TX propia. **AC:** AC-SF-07, AC-SF-08, AC-SF-09, AC-SF-10, AC-SF-11, AC-SF-30.
- [ ] **T12b — `resolveClientIp`.** `src/lib/net/client-ip.ts`: hop confiable desde la **derecha** (cantidad de proxies por env, default 1 detrás de Traefik), validar con `isIP`; **nunca** `x-forwarded-for` crudo ni `split(",")[0]` (el extremo izquierdo lo controla el cliente: `admin-mutation.ts:69` es el anti-patrón). Lo usan checkout y antifraude; Admin migra en la fase admin. **AC:** AC-SF-28.
- [ ] **T13 — `qr_payload` en Pagos.** `src/features/payments/lib/start-payment.ts`: para `qr_bob`, `ManualQrBobAdapter.createPaymentIntent` → persistir `qr_payload` + `provider_ref` en la misma TX (hoy **no** existe: V5). Sin cambiar el comportamiento de binance/wallet. **AC:** AC-SF-12; cierre con `npm run test:pagos` + `npm run mutation:pagos` verdes.
- [ ] **T14 — Start/retry payment.** `src/features/checkout/lib/order-payment.ts` + `src/app/api/orders/[token]/payment/route.ts`: lock de orden, devolver pago abierto, `ORDER_NOT_PAYABLE`, `PAYMENT_METHOD_DISABLED`(422)/`START_PAYMENT_FAILED`(502). El reintento se dispara desde `/pedido/[token]` o QR vencido. **AC:** AC-SF-12, AC-SF-30, recovery de fallo parcial.
- [ ] **T15 — `/checkout/pago` (sin token).** Crear la pantalla de método: email invitado (**obligatorio**, enmienda 6 — el CTA no se habilita sin email válido) + Turnstile, métricas de método, `handleCheckout` → `POST /api/orders`. Post-`201`: `qr_bob` → `/checkout/pago/[token]/qr`, `binance_pay` → `checkout_url`, `wallet` → `/pedido/[token]`; si `startPayment.ok=false` queda en `pending_payment` con CTA de reintento. **No** se crea `/checkout/pago/[token]` como pantalla de selección (AC-SF-31). **AC:** AC-SF-09, AC-SF-11, AC-SF-12, AC-SF-31, AC-SF-32.
  - Verifica: `tests/storefront/api-orders.test.ts` (concurrencia 5× mismo key → 1 orden; campo extra `total` → se descarta y `orders.total` es el del servidor; sin `Idempotency-Key` → 422; token A≠B; captcha; 429; headers), `order-payment.test.ts`, `client-ip.test.ts`.

**Commit U4** — pathspec: `src/app/api/orders/route.ts`, `src/app/api/orders/[token]/payment/`, `src/features/checkout/lib/order-payment.ts`, `src/features/payments/lib/start-payment.ts`, `src/lib/net/`, `src/app/(shop)/checkout/pago/`, `src/features/checkout/components/`, `tests/storefront/api-orders.test.ts`, `tests/storefront/order-payment.test.ts`, `tests/storefront/client-ip.test.ts`.

---

## U5 — QR real y confirmación de pago

- [ ] **T16 — Countdown con reloj inyectado.** `src/features/order-confirmation/lib/expiry-countdown.ts` (`computeRemainingSeconds(expiresAt, nowMs)`), usado por `src/app/(shop)/checkout/pago/[token]/qr/page.tsx` y `QrCodeDisplay`. **AC:** AC-SF-13.
- [ ] **T17 — QR desde `payments`.** Eliminar `countdownInitialSeconds`, `movementId` y el QR placeholder: renderizar `displayPayload`/`checkoutUrl` y el vencimiento reales; copy de QR BOB: "un administrador confirmará tu pago" (sin promesa de detección automática); estado expirado. **AC:** AC-SF-13, AC-SF-18 (no-store).
  - Verifica: `tests/storefront/expiry-countdown.test.ts` + smoke con pago vencido.

**Commit U5** — pathspec: `src/app/(shop)/checkout/pago/`, `src/features/checkout/components/`, `src/features/order-confirmation/lib/expiry-countdown.ts`, `data/checkout-pago*`, `tests/storefront/expiry-countdown.test.ts`.

---

## U6 — `/pedido/[token]` real

- [ ] **T18 — Consumir el puerto real de Entrega.** El puerto ya existe en `main`: `src/features/entrega/ports/order-delivery-view-port.ts` (`getOrderDeliveryView(input): Promise<OrderDeliveryViewDTO>`, enmienda 5/B4). Storefront **lo importa** en `src/features/checkout/lib/order-read.ts` y **no** crea `order-delivery-view-port.ts` en `order-confirmation/` ni stub de DTO; consulta `order_items` solo el lector de Entrega. En tests, adapter de test del tipo del puerto con `content: null`. **AC:** AC-SF-17.
- [ ] **T19 — Copy de estados.** `src/features/order-confirmation/lib/order-status-copy.ts`: 6 estados + fallback, con variante visual por estado. **AC:** AC-SF-16.
- [ ] **T20 — `GET /api/orders/[token]`.** `src/features/checkout/lib/order-read.ts` + route handler: orden + último pago + ítems, `CHECKOUT_RL.pollIp`, `ORDER_NOT_FOUND` genérico. **AC:** AC-SF-15, AC-SF-17.
- [ ] **T21 — Página y poll.** Renombrar a `/pedido/[token]`, borrar la rama mock por longitud, `StatusBanner` con copy real, `OrderAccessPanel` con poll real de 5 s (hook `use-order-status`), 404 genérica. **AC:** AC-SF-14, AC-SF-15, AC-SF-16.
- [ ] **T22 — Headers (`src/proxy.ts`).** Crear `src/proxy.ts` (Storefront es dueño del archivo) con matcher **obligatorio**: `/pedido/:path*`, `/checkout/pago/:path*`, `/api/orders/:path*` **+ rutas con token de Cuenta** (`/verificar-correo/:path*`, `/recuperar-contrasena/:path*`) → `Cache-Control: no-store` + `Referrer-Policy: no-referrer` en HTML **y** payloads RSC (`?_rsc=`). **No** duplicar el mecanismo en `next.config.ts` (V2: `proxy.ts` corre antes de cerrar HTML y RSC). **AC:** AC-SF-18.
  - Verifica: `tests/storefront/order-read.test.ts`, `order-delivery-port.test.ts`, `pedido-smoke.test.tsx`, `headers.test.ts` (assert sobre HTML y `?_rsc=`).

**Commit U6** — pathspec: `src/features/checkout/lib/order-read.ts`, `src/app/api/orders/[token]/route.ts`, `src/app/(shop)/pedido/`, `src/features/order-confirmation/`, `src/proxy.ts`, `data/order-confirmation*`, `tests/storefront/` — **sin** `src/features/order-confirmation/lib/order-delivery-view-port.ts` (el puerto real vive en `src/features/entrega/ports/`, ya en `main`; enmienda 5/B4).

---

## U7 — Recuperar, reclamar, vincular y CTA del PDP

- [ ] **T23 — Recover.** `src/app/api/orders/recover/route.ts` (Turnstile + 5/h) y página `/pedido/recuperar` con formulario accesible y lista de últimos 10. **AC:** AC-SF-19, AC-SF-25.
- [ ] **T24 — Claim.** `src/app/api/orders/[token]/claim/route.ts` (sesión o email invitado, 10/h, idempotente). **AC:** AC-SF-20.
- [ ] **T25 — Link.** `src/app/api/orders/[token]/link/route.ts` fail-closed `EMAIL_NOT_VERIFIED` (10/h por usuario). **AC:** AC-SF-21.
- [x] **T26 — CTA del PDP.** `ProductDetailClient`: `addLine({variantId, quantity, inputData, display})` + `router.push("/carrito")`; eliminar `pedidoHref`/`/pedido/${slug}` de `PurchaseBox` y `PurchaseBottomBar`; validar campos requeridos antes de agregar. **AC:** AC-SF-22, AC-SF-25. **(Enmienda 8, 2026-12-10: verificada hecha — `rg pedidoHref src/features/product-detail` → 0 resultados.)**
  - Verifica: `tests/storefront/order-access-api.test.ts` + smoke del PDP (agregar, recargar, ver carrito).

**Commit U7** — pathspec: `src/app/api/orders/`, `src/app/(shop)/pedido/`, `src/features/product-detail/`, `tests/storefront/order-access-api.test.ts`.

---

## U8 — Verificación, mutación y cierre

- [ ] **T27 — Suite.** `scripts/run-storefront-tests.mjs` + `npm run test:storefront` en `package.json`; harness PG local :5433 con teardown. **AC:** AC-SF-26.
- [ ] **T28 — Mutación.** `tests/storefront/stryker.config.json` + `scripts/run-storefront-mutation.mjs` + `npm run mutation:storefront`; mutar solo módulos puros; documentar equivalentes. **AC:** AC-SF-27.
- [ ] **T29 — Documentación y estado.** Actualizar `specs/storefront/STATUS.md` (apply, evidencia, D-STOCK-PAID **CERRADA** — commit `978a6ad` + `tests/checkout/release-stock-paid.test.ts`, `link` bloqueado, QR manual depende de Admin ORD, rate limit 1 réplica) y registrar las contradicciones que sigan abiertas. **AC:** —
- [ ] **T30 — Cierre.** `npx tsc --noEmit` + `npm run lint` + `npm run sdd:arch` + `npm run test:storefront` + `npm run test:checkout` + `npm run test:pagos` + `npm run sdd:verify` en verde; commit final por pathspec.

**Commit U8** — pathspec: `scripts/run-storefront-*.mjs`, `tests/storefront/`, `package.json`, `specs/storefront/`.

---

## Orden y dependencias

```
U0 → U1 → U2 → U3 → U4 → U5 → U6 → U7 → U8
```

- U1 depende de U0 solo por convención de commits; puede ir antes de U0 sin romper.
- U4 requiere U0 (schemas) y U3 (quote ya validado en `/checkout`).
- U5 y U6 comparten el endpoint de lectura: **U6/T20 debe aterrizar antes** que T16-T17 si se implementa el QR con datos reales; si se invierte, el QR usa el endpoint de U6 igual (el contrato ya está fijado en design §3.2).
- U7 es independiente del resto salvo T26, que necesita U2 (store del carrito).
- **Dependencia externa (S12):** con `qr_bob` la venta NO cierra de punta a punta hasta que aterrice la confirmación manual en Admin ORD (enmienda 3 de `specs/admin`: Action `requireAdmin` + `adminConfirmQrBobPayment` + pantalla "Pagos por confirmar"). Es **bloqueante de go-live** y depende del APPLY de Acceso.

## Fuera de estas tasks

Login/registro (Acceso), proveedores/webhooks/refunds (Pagos), fulfillment y descifrado (Entrega), umbrales y colas de admin (Admin/Antifraude), migraciones (no hay).

📚 Referencias cargadas: specs/storefront/{spec,design,explore}.md, constitution-codigo.mdc (Testing), constitution-fases.mdc (nivel 3 / segundo eje), frontend-layers.mdc, patterns-by-layer.mdc
