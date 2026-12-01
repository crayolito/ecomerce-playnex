# Spec — status-modal

## Problema
El PDP no tiene feedback bloqueante para “variante ya no disponible” ni “pago no procesado”. Hace falta un modal reutilizable, UI-only.

## Scope (MoSCoW)

### Must
- Componente `StatusModal` en `src/components/status-modal.tsx`:
  - Overlay + panel; `blocking` (default true) → **no** cierra por click en overlay.
  - Escape y botón Cancelar cierran (vuelve a la vista de producto).
  - Props: `open`, `status: 'warning' | 'error'`, `title`, `description`, `primaryLabel`, `secondaryLabel`, `onPrimary`, `onSecondary`/`onClose`, `blocking?`.
  - Ícono SVG inline warning/error (tokens only; sin deps).
  - Focus: al abrir, foco al diálogo; `role="dialog"` + `aria-modal="true"` + `aria-labelledby`/`aria-describedby`.
- Presets tipados en `data/status-modal.ts` (o junto a product-detail):
  - **warning:** título «Esta variante ya no está disponible»; texto 1–2 líneas; primaria «Elegir otra variante»; secundaria «Cancelar».
  - **error:** título «No pudimos procesar tu pago»; texto 1–2 líneas; primaria «Reintentar pago»; secundaria «Cancelar».
- Cableado PDP (mock, sin pagos reales):
  - Continuar con variante “stale” (ej. la de mayor denom.) → modal warning.
  - Continuar con otras variantes → modal error (pago fallido simulado).
  - Primaria warning → cierra + limpia selección de variante.
  - Primaria error → cierra (reintento noop).
  - Cancelar → cierra, mantiene vista producto.

### Won't
- Pagos reales, API, auth, Vitest (deuda opt-out prototipo).
- Cierre por click afuera cuando `blocking`.

## Paths en scope
- `src/components/status-modal.tsx`
- `data/status-modal.ts` (presets)
- `src/features/product-detail/components/product-detail-client.tsx`
- `src/features/product-detail/components/purchase-box.tsx`

## Criterios
1. Modal warning y error renderizan título/acciones del brief.
2. Click overlay no cierra si blocking.
3. Cancelar cierra.
4. Continuar en PDP abre el modal según mock.
5. `npm run build` exit 0.
6. Cero hex nuevos / cero deps nuevas.

## 🛑 Deuda
- Vitest focus-trap/Escape: opt-out prototipo.
- Pago real: Won't.

Aprobado por dev: 2026-12-01 sha256:47292013dac7
