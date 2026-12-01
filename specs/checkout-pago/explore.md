# Explore — checkout-pago

> Maquetar `/checkout/pago` (selección de método) y `/checkout/pago/qr` (pago QR Boliviano). Solo UI + mock. Reusar `OrderSummary`, chrome shop, grilla `lg:grid-cols-[1fr_380px]`, tokens existentes. Sin pasarela ni API.

## Memoria previa consultada

- Cart-view archivado: OrderSummary + CartBottomBar + utilidad grid + opt-out Vitest con verify = build. **Implica:** reusar OrderSummary sin editarlo; mismo piso de verify.
- Spec cart-view Won't pagos/checkout real. **Implica:** este ciclo abre la maqueta checkout, no el cobro.
- Tokens en `globals.css` (brand/bg/surface/text/muted/action/warning + elevate). **Implica:** conformidad; cero hex en TSX.
- Home `paymentMethods` incluye `pay-qr` → `/placeholders/pay-qr.svg`. **Implica:** reusar ícono para QR Boliviano; no tocar Home.
- No existe `AccountStep` ni rutas `/checkout`. **Implica:** no inventar paso cuenta; carrito CTA sigue noop.

## Propiedades del cambio

- **Tipo:** UI mock / maqueta de flujo (2 pantallas nuevas).
- **Riesgo:** BAJO — sin API, sin dinero real, sin mutaciones; blast en carpetas nuevas.
- **Capa:** App Router pages + feature presentacional + fixtures `/data`.
- **Contrato futuro:** `QrPaymentProps` tipado para enganchar API después sin rehacer UI.
- **Timer:** `setInterval` solo en cliente para countdown visual (comentado ante gate de scheduler).

## Blast radius (codegraph)

| Símbolo / path | Impacto |
|---|---|
| `OrderSummary` / `CartBottomBar` | Consumo import-only; **cero** edits |
| `VariantCard` | Solo patrón visual copiado; **cero** edits |
| `computeCartTotals` + `cartViewMocks.filled` | Consumo para totales consistentes |
| `StoreHeader` / `StoreFooter` | Import chrome; **cero** edits |
| `shopHomeMocks.paymentMethods` / Home | Ícono `pay-qr` reusado por path; Home intacto |
| Pasarela / webhooks / DAL | Fuera de scope |
| Nuevos: `src/features/checkout/**`, `src/app/(shop)/checkout/**`, `data/checkout-pago*` | Crea el flujo |

## Qué existe hoy

| Pieza | Estado |
|---|---|
| `/carrito` + OrderSummary | Existe, aprobado |
| `/checkout/*` | No existe |
| AccountStep | No existe |
| Placeholder QR pago | Crear `qr-payment.svg`; reusar `pay-qr.svg` para método |

## Verify esperado

`npm run build` exit 0 + browser: selección, CTA disabled, navegación solo QR Boliviano, countdown. Opt-out Vitest (prototipo, sin cobro).

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
