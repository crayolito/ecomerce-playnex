# Explore — status-modal

## Qué existe
- PDP `product-detail` con `PurchaseBox` CTA Continuar = noop.
- No hay Modal/Dialog en el repo (`codegraph_explore`).
- Tokens: brand/bg/surface/text/muted/action. Íconos SVG inline (shop-home).

## Pedido
Modal bloqueante (sin cierre por click afuera): icono warning|error, título, texto 1–2 líneas, CTA primaria + Cancelar secundaria. Dos contenidos: variante no disponible / pago fallido. Cablear en PDP UI-only.

## Blast radius
- Nuevo: `src/components/status-modal.tsx` (+ presets).
- Toca: `product-detail-client.tsx`, `purchase-box.tsx` (onContinue).
- No toca Header/Footer/admin.

## Clasificación
| Eje | Valor |
|---|---|
| Tamaño | Mediano chico |
| Riesgo | BAJO |
| Ruta | mediana → apply (spec corta) |

## Tests
Opt-out prototipo UI (como shop-home/product-detail): verify = build + asserts.
