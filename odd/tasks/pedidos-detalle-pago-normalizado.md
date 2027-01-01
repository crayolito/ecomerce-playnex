# pedidos-detalle-pago-normalizado — detalle de pedido con montos de pago normalizados

Objetivo: al abrir «Ver detalle» (o el drawer del pedido) el modal dejaba de renderizar y caía al error boundary porque el DTO de pagos devolvía `amount_expected::text` con la escala `numeric(20,8)` (`"143.50000000"`) y `formatOrderAmount` solo acepta hasta 2 decimales (`amountToCents: monto decimal inválido`). Se normaliza el monto en la capa de aplicación con el helper existente `normalizeExpectedAmount`.

Paths: src/features/admin/application/get-order.ts, tests/admin/orders-detail.test.ts, odd/tasks/pedidos-detalle-pago-normalizado.md
Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2027-01-01 sha256:21b2accabe6a (sellado por agente; dev dijo: "Compradohau origen entrega atención debe a ver acciones te dije ver detalles skskkssjss")

## Specs

- Pedido textual del dev que exige que «Ver detalle» funcione: «Compradohau origen entrega atención debe a ver acciones te dije ver detalles skskkssjss» y «lo estoy mirando en minlocla te dije limpies la tabla de pedidos claramente y que las acciones la déjé en un lado jabrba específicamente actualmente sigue apretó todo».
- **S1 — Monto de pago normalizado en el DTO.** `getOrder` devuelve cada `payments[].amountExpected` con la misma normalización que el resto del proyecto (`normalizeExpectedAmount`: sin ceros sobrantes a la derecha, mínimo 2 decimales; `"30.00000000"` → `"30.00"`). El contrato de campos no cambia.
- **S2 — El detalle abre y formatea montos.** Con el monto normalizado, `formatOrderAmount` no lanza `amountToCents: monto decimal inválido` y el modal/drawer renderizan pagos (verificado en navegador con el pedido PX-001027).
- **S3 — Test de regresión.** `tests/admin/orders-detail.test.ts` afirma `payments[0].amountExpected === "30.00"` para un pago sembrado con `amount_expected = 30` (numeric(20,8)).
- Vuelta atrás: revertir el commit de esta unidad.
- Riesgo: ítem 3 moderado — cambia el valor expuesto de un campo existente del DTO admin (normalización de formato, sin renombrar ni quitar campos); cubierto por test de integración con PG real.

## Tasks

- [x] T1 — S3 — agregar assertion de `amountExpected` en `tests/admin/orders-detail.test.ts` y observar RED.
- [x] T2 — S1/S2 — normalizar `payments[].amountExpected` en `getOrder`; observar GREEN; verificar en navegador que el modal abre.
- [x] T3 — Correr typecheck/lint, `sdd:verify` y registrar recibo.

## Log

- **L1** — Bug detectado al verificar `pedidos-tabla-limpia-ver-detalle` en local: abrir «Ver detalle» o el drawer del pedido caía a «Algo salió mal» con `amountToCents: monto decimal inválido` en `admin-orders-table.tsx:601` (pago `143.50000000`). Causa raíz: escala de `payments.amount_expected` (numeric(20,8)).
