# Spec — checkout-pago

⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)
- Rutas `/checkout/pago` + `/checkout/pago/qr` + `features/checkout/*` + mocks `data/checkout-pago*`: tocado, sin Vitest → **deuda explícita (opt-out prototipo; verify = `npm run build` + asserts estructurales / browser)**
- Countdown visual `setInterval` en cliente: sin test de timer → **misma deuda**
- Navegación CTA → QR solo si método `qr-boliviano`: sin e2e → **misma deuda**
- Cobro real / generación QR / detección de pago: **fuera de scope** (otro ciclo)

## Problema

No existen las pantallas de selección de método de pago ni de pago con QR Boliviano como continuación del carrito. Falta maquetar `/checkout/pago` y `/checkout/pago/qr` (solo UI + mock), reutilizando `OrderSummary`, chrome shop y tokens existentes, **sin** cablear pasarela ni API de pagos.

## Scope (MoSCoW)

### Must

1. **Ruta** `src/app/(shop)/checkout/pago/page.tsx` — chrome `StoreHeader` + `main` + `StoreFooter`; layout `lg:grid-cols-[1fr_380px]`.
2. **Ruta** `src/app/(shop)/checkout/pago/qr/page.tsx` — mismo chrome y grilla.
3. **Feature** `src/features/checkout/`:
   - `payment-method-step.tsx` — selección local + navegación.
   - `payment-method-card.tsx` — radio; estilo selected/default como `VariantCard` (sin editar VariantCard).
   - `qr-payment-view.tsx` — arma `expiresAt` y orquesta countdown.
   - `qr-code-display.tsx` — imagen QR + countdown.
   - `payment-details.tsx` — monto / descripción / ID / banner.
4. **Mocks** `data/checkout-pago.types.ts` + `data/checkout-pago.ts`:
   - Métodos: Binance Pay, PayPal, QR Boliviano (`id: qr-boliviano`; ícono Home `pay-qr.svg`).
   - Contrato `QrPaymentProps`: `amountCentavos`, `qrImageUrl`, `movementId`, `expiresAt`, `description`.
5. **Paso método:**
   - Link «← Volver al carrito» → `/carrito`.
   - Título «Métodos de Pago»; subtítulo «Selecciona tu método de pago preferido».
   - Nada seleccionado al entrar → CTA disabled.
   - Reusar `OrderSummary` + `CartBottomBar` (mobile); `onCheckout` navega a `/checkout/pago/qr` **solo** si `qr-boliviano`; Binance/PayPal = TODO sin pantalla.
6. **Paso QR:**
   - Link «← Volver al inicio» → `/`.
   - Título «Pago con QR Boliviano».
   - Countdown mock desde 22:27 (`expiresAt = now + 1347s`); `setInterval` 1s cliente con cleanup; al 00:00 se queda (sin redirect/API). Comentario: timer visual browser, no scheduler servidor.
   - 4 instrucciones numeradas (abrir app bancaria; buscar Pagar/Escanear QR; escanear; esperar confirmación).
   - `DetallesDePago`: monto `text-action`; descripción «Pedido PlayNexStore»; `movementId` mock; banner warning exacto del brief.
7. **Conformidad visual:** tokens `bg|surface|text|muted|action|warning|brand` + `shadow-elevate-*`; cero hex en componentes TSX.
8. **Sin tocar:** `OrderSummary`, `VariantCard`, `cart-view-client`, Home, pasarela, route handlers, precios servidor.

### Should

- Totales del paso método = `computeCartTotals(cartViewMocks.filled)`.
- `data-testid`: `payment-method-step`, `payment-method-card`, `qr-payment-view`, `qr-code-display`, `payment-details`, countdown.
- Atmósfera `color-mix` brand/action como carrito.

### Won't

- AccountStep / paso cuenta (no existe; no inventar).
- Binance Pay / PayPal pantallas reales.
- API pagos, webhooks, detección automática, precios servidor.
- Editar `OrderSummary` / `VariantCard` / carrito CTA noop.
- Vitest / Playwright (**opt-out prototipo**, misma clase que cart-view).

## Contrato QrPaymentProps (punto de conexión API)

| Campo | Tipo | Uso UI | Nota API |
|---|---|---|---|
| `amountCentavos` | `number` | Monto grande en DetallesDePago | Centavos enteros (misma unidad carrito). No `amount` decimal ambiguo. |
| `qrImageUrl` | `string` | Imagen en QRCodeDisplay | Mock: `/placeholders/qr-payment.svg`. API reemplaza URL. |
| `movementId` | `string` | ID en DetallesDePago | Mock: `mock-mov-001`. |
| `expiresAt` | `string` (ISO-8601) | Countdown en QRCodeDisplay | Cliente deriva segundos restantes. |
| `description` | `string` | Texto en DetallesDePago | Extra del brief; pedido de tienda. |

`QRCodeDisplay` consume `qrImageUrl` + `expiresAt` (recibe el objeto completo).
`DetallesDePago` / `PaymentDetails` consume `amountCentavos` + `description` + `movementId`.

## Criterios de aceptación

1. `/checkout/pago` renderiza lista de 3 métodos + OrderSummary sticky.
2. Sin selección → CTA desktop (`cart-checkout-cta`) y mobile (`cart-checkout-cta-mobile`) disabled.
3. Seleccionar QR Boliviano + CTA → navega a `/checkout/pago/qr`.
4. Seleccionar Binance o PayPal + CTA → no navega (TODO).
5. `/checkout/pago/qr` muestra QR, countdown que baja, 4 pasos, detalles con monto/ID/banner.
6. Props tipadas `QrPaymentProps` sin fetch en componentes.
7. `npm run build` exit 0.
8. Tokens-only; sin hex de producto en `features/checkout`.

## Deuda aceptada

| Ítem | Estado |
|---|---|
| Vitest / e2e nivel 2 selección–CTA–countdown | **Aceptada (prototipo)** — verify = build + browser |
| Cobro real / API QR / confirmación | **Fuera de scope** — otro ciclo |
| Pantallas Binance / PayPal | **TODO explícito** |

## Paths en scope

- `src/features/checkout/**`
- `src/app/(shop)/checkout/**`
- `src/features/cart-view/components/order-summary.tsx`
- `src/features/cart-view/components/cart-bottom-bar.tsx`
- `data/checkout-pago.ts`
- `data/checkout-pago.types.ts`
- `public/placeholders/qr-payment.svg`
- `specs/checkout-pago/**`

## Aprobación

Plan adjunto aprobado por el DEV (implementación autorizada). Gate: paths `features/checkout/**` + `app/**/checkout/**` en `sdd.paths.json`.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Aprobado por dev: 2026-12-01 sha256:1e1ea92a30c7
