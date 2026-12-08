# Tasks — Storefront (camino de venta real)

> Base: `specs/storefront/{spec,design}.md`. **Apply NO autorizado**: falta el sello del dev (`Aprobado por dev` + `sdd-gate.mjs approve specs/storefront`) y el checkpoint de design.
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

- [ ] **T1 — Schemas compartidos.** Crear `src/features/checkout/lib/contract.ts` con `cartLineSchema`, `quoteRequestSchema`, `createOrderRequestSchema`, `recoverRequestSchema` y los tipos de respuesta (`QuoteResult`, `OrderStateView`). Zod 4: `z.uuid()`, `z.email()`; `.strict()` en los objetos de request. **AC:** AC-SF-07, AC-SF-24 (base).
  - Verifica: `npx tsc --noEmit`; test de parseo (campos extra `total`/`role` descartados).
- [ ] **T2 — Catálogo de copy de errores.** Crear `src/features/checkout/lib/checkout-error-copy.ts` con los 22 códigos de la tabla de `spec.md` (title + acción + severidad), siguiendo `src/features/product-detail/lib/catalog-error-copy.ts`. **AC:** AC-SF-24.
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

- [ ] **T6 — Estado puro.** `src/features/cart-view/lib/cart-state.ts`: `CartState` v1, `readCartState` (nunca lanza), `addLine`, `removeLine`, `setQuantity` (tope 10), `clear`, `toCreateOrderLines`, `estimateTotals` (centavos desde `unitPriceAmount`), `shouldPromptCurrencyChange`. **AC:** AC-SF-01, AC-SF-02, AC-SF-03 (lado cliente).
- [ ] **T7 — Adaptador y store.** `cart-storage.ts` (guardas SSR/cuota/JSON) + `cart-store.ts` (`useSyncExternalStore`, `getServerSnapshot = () => null`) + hook `use-cart.ts`. **AC:** AC-SF-04.
- [ ] **T8 — Cablear pantallas.** `/carrito` lee del store (sin `cartViewMocks`), badge/contador en el header, estado vacío y "precio estimado" visible. **AC:** AC-SF-01, AC-SF-03.
  - Verifica: `tests/storefront/cart-state.test.ts`, `cart-storage.test.ts`; smoke manual de recarga y de segundo tab.

**Commit U2** — pathspec: `src/features/cart-view/`, `src/app/(shop)/carrito/`, `data/cart-view*`, `tests/storefront/cart-*.test.ts`.

---

## U3 — Quote y `/checkout` real

- [ ] **T9 — Use case de quote.** `src/features/checkout/lib/quote-order.ts` reusando `resolveUnitPrice`, `loadLatestUsdToBobRate`, `addLineToSubtotal`, `totalFromSubtotalCents`; líneas caídas → `status:"unavailable"`; FX ausente → `FX_RATE_MISSING`. **AC:** AC-SF-05, AC-SF-06.
- [ ] **T10 — Route handler.** `src/app/api/orders/quote/route.ts`: Zod, rate limit (regla nueva `QUOTE` 30/min IP en `src/features/checkout/lib/rate-limit.ts`), `{data}` / problem+json, `no-store`. **AC:** AC-SF-05, AC-SF-10 (lado quote).
- [ ] **T11 — `/checkout` real.** Reemplazar mocks: ítems del store, email de sesión real (`getSession()`), sin `MOCK_IS_LOGGED_IN`, total del quote, líneas no disponibles accionables, "Continuar" navega a `/checkout/pago` (el pedido se crea al elegir método). **AC:** AC-SF-05, AC-SF-25.
  - Verifica: `tests/storefront/quote-order.test.ts` (conteos de tablas antes/después) + smoke.

**Commit U3** — pathspec: `src/features/checkout/lib/quote-order.ts`, `src/features/checkout/lib/rate-limit.ts`, `src/app/api/orders/quote/`, `src/app/(shop)/checkout/page.tsx`, `src/features/checkout/components/checkout-view-client.tsx`, `tests/storefront/quote-order.test.ts`.

---

## U4 — Create order y start payment (borde de dinero)

- [ ] **T12 — `POST /api/orders`.** `src/app/api/orders/route.ts`: `Idempotency-Key` obligatorio, Zod, `getSession()`, `CHECKOUT_RL.createIp`, deps (`getPool`, `createStartPaymentPort`, `createTurnstileCaptchaPort`), `201 {data: CreateOrderResult}`, problem+json; **sin** TX propia. **AC:** AC-SF-07, AC-SF-08, AC-SF-09, AC-SF-10, AC-SF-11.
- [ ] **T13 — `qr_payload` en Pagos.** `src/features/payments/lib/start-payment.ts`: para `qr_bob`, `ManualQrBobAdapter.createPaymentIntent` → persistir `qr_payload` + `provider_ref` en la misma TX. Sin cambiar el comportamiento de binance/wallet. **AC:** AC-SF-12.
- [ ] **T14 — Start/retry payment.** `src/features/checkout/lib/order-payment.ts` + `src/app/api/orders/[token]/payment/route.ts`: lock de orden, devolver pago abierto, `ORDER_NOT_PAYABLE`, `PAYMENT_METHOD_DISABLED`/`START_PAYMENT_FAILED`. **AC:** AC-SF-12, recovery de fallo parcial.
- [ ] **T15 — `/checkout/pago/[token]`.** Crear la ruta con token (reemplaza `/checkout/pago`): métodos desde la orden real, email invitado + Turnstile, métricas de método, `handleCheckout` → `POST /api/orders` (o `.../payment` si ya existe pago). **AC:** AC-SF-09, AC-SF-11, AC-SF-12.
  - Verifica: `tests/storefront/api-orders.test.ts` (concurrencia 5× mismo key → 1 orden; token A≠B; captcha; 429; headers), `order-payment.test.ts`.

**Commit U4** — pathspec: `src/app/api/orders/route.ts`, `src/app/api/orders/[token]/payment/`, `src/features/checkout/lib/order-payment.ts`, `src/features/payments/lib/start-payment.ts`, `src/app/(shop)/checkout/pago/`, `src/features/checkout/components/`, `tests/storefront/api-orders.test.ts`, `tests/storefront/order-payment.test.ts`.

---

## U5 — QR real y confirmación de pago

- [ ] **T16 — Countdown con reloj inyectado.** `src/features/order-confirmation/lib/expiry-countdown.ts` (`computeRemainingSeconds(expiresAt, nowMs)`), usado por `src/app/(shop)/checkout/pago/[token]/qr/page.tsx` y `QrCodeDisplay`. **AC:** AC-SF-13.
- [ ] **T17 — QR desde `payments`.** Eliminar `countdownInitialSeconds`, `movementId` y el QR placeholder: renderizar `displayPayload`/`checkoutUrl` y el vencimiento reales; copy de QR BOB: "un administrador confirmará tu pago" (sin promesa de detección automática); estado expirado. **AC:** AC-SF-13, AC-SF-18 (no-store).
  - Verifica: `tests/storefront/expiry-countdown.test.ts` + smoke con pago vencido.

**Commit U5** — pathspec: `src/app/(shop)/checkout/pago/`, `src/features/checkout/components/`, `src/features/order-confirmation/lib/expiry-countdown.ts`, `data/checkout-pago*`, `tests/storefront/expiry-countdown.test.ts`.

---

## U6 — `/pedido/[token]` real

- [ ] **T18 — Repositorio de vista.** `src/features/order-confirmation/lib/order-delivery-view.ts`: `orders` + `order_items` → `OrderDeliveryViewDTO` con allowlist; `content: null`. **AC:** AC-SF-17.
- [ ] **T19 — Copy de estados.** `src/features/order-confirmation/lib/order-status-copy.ts`: 6 estados + fallback, con variante visual por estado. **AC:** AC-SF-16.
- [ ] **T20 — `GET /api/orders/[token]`.** `src/features/checkout/lib/order-read.ts` + route handler: orden + último pago + ítems, `CHECKOUT_RL.pollIp`, `ORDER_NOT_FOUND` genérico. **AC:** AC-SF-15, AC-SF-17.
- [ ] **T21 — Página y poll.** Renombrar a `/pedido/[token]`, borrar la rama mock por longitud, `StatusBanner` con copy real, `OrderAccessPanel` con poll real de 5 s (hook `use-order-status`), 404 genérica. **AC:** AC-SF-14, AC-SF-15, AC-SF-16.
- [ ] **T22 — Headers.** Crear `src/proxy.ts` con matcher `/pedido/:path*` y `/api/orders/:path*` → `Referrer-Policy: no-referrer` + `Cache-Control: no-store`. **AC:** AC-SF-18.
  - Verifica: `tests/storefront/order-read.test.ts`, `order-delivery-view.test.ts`, `pedido-smoke.test.tsx`, `headers.test.ts`.

**Commit U6** — pathspec: `src/features/checkout/lib/order-read.ts`, `src/app/api/orders/[token]/route.ts`, `src/app/(shop)/pedido/`, `src/features/order-confirmation/`, `src/proxy.ts`, `data/order-confirmation*`, `tests/storefront/`.

---

## U7 — Recuperar, reclamar, vincular y CTA del PDP

- [ ] **T23 — Recover.** `src/app/api/orders/recover/route.ts` (Turnstile + 5/h) y página `/pedido/recuperar` con formulario accesible y lista de últimos 10. **AC:** AC-SF-19, AC-SF-25.
- [ ] **T24 — Claim.** `src/app/api/orders/[token]/claim/route.ts` (sesión o email invitado, 10/h, idempotente). **AC:** AC-SF-20.
- [ ] **T25 — Link.** `src/app/api/orders/[token]/link/route.ts` fail-closed `EMAIL_NOT_VERIFIED` (10/h por usuario). **AC:** AC-SF-21.
- [ ] **T26 — CTA del PDP.** `ProductDetailClient`: `addLine({variantId, quantity, inputData, display})` + `router.push("/carrito")`; eliminar `pedidoHref`/`/pedido/${slug}` de `PurchaseBox` y `PurchaseBottomBar`; validar campos requeridos antes de agregar. **AC:** AC-SF-22, AC-SF-25.
  - Verifica: `tests/storefront/order-access-api.test.ts` + smoke del PDP (agregar, recargar, ver carrito).

**Commit U7** — pathspec: `src/app/api/orders/`, `src/app/(shop)/pedido/`, `src/features/product-detail/`, `tests/storefront/order-access-api.test.ts`.

---

## U8 — Verificación, mutación y cierre

- [ ] **T27 — Suite.** `scripts/run-storefront-tests.mjs` + `npm run test:storefront` en `package.json`; harness PG local :5433 con teardown. **AC:** AC-SF-26.
- [ ] **T28 — Mutación.** `tests/storefront/stryker.config.json` + `scripts/run-storefront-mutation.mjs` + `npm run mutation:storefront`; mutar solo módulos puros; documentar equivalentes. **AC:** AC-SF-27.
- [ ] **T29 — Documentación y estado.** Actualizar `specs/storefront/STATUS.md` (apply, evidencia, deuda heredada D-STOCK-PAID, `link` bloqueado, QR manual, rate limit 1 réplica) y registrar las contradicciones que sigan abiertas. **AC:** —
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

## Fuera de estas tasks

Login/registro (Acceso), proveedores/webhooks/refunds (Pagos), fulfillment y descifrado (Entrega), umbrales y colas de admin (Admin/Antifraude), migraciones (no hay).

📚 Referencias cargadas: specs/storefront/{spec,design,explore}.md, constitution-codigo.mdc (Testing), constitution-fases.mdc (nivel 3 / segundo eje), frontend-layers.mdc, patterns-by-layer.mdc
