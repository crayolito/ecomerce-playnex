# pedidos-tabla-limpia-ver-detalle — tabla de pedidos sin columnas apretadas y acción «Ver detalle»

Objetivo: dejar `/admin/pedidos` legible en una sola pasada: tabla solo con Pedido (código + fecha), Cliente, Estado, Total y Acciones; el resto de los datos (Comprador, Origen, Atención) y las acciones de entrega pasan al modal que abre el botón «Ver detalle» de la columna Acciones.

Paths: src/features/admin/components/admin-orders-table.tsx, tests/admin/categorias-home-pedidos-toast-ui.test.ts, tests/admin/orders-unified-ui.test.ts, odd/tasks/pedidos-tabla-limpia-ver-detalle.md
Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2027-01-01 sha256:ab86e5558ac7 (sellado por agente; dev dijo: "lo estoy mirando en minlocla te dije limpies la tabla de pedidos claramente y que las acciones la dejé en un lado jabrba específicamente actualmente sigue apretó todo")

## Specs

- Pedido textual del dev: «lo estoy mirando en minlocla te dije limpies la tabla de pedidos claramente y que las acciones la dejé en un lado jabrba específicamente actualmente sigue apretó todo».
- Respuesta del dev a la consulta de columnas: «Compradohau origen entrega atención debe a ver acciones te dije ver detalles skskkssjss».
- Opción elegida para Acciones (`single_view`): «Un solo botón «Ver / Entregar» por fila que abre el modal con el detalle y las acciones de cada ítem (Admin/Proveedor). Si no hay nada operativo igual abre el modal como «Ver».»
- **S1 — Tabla sin apretujar.** Columnas de la tabla: Pedido (código clickeable + fecha debajo), Cliente, Estado, Total y Acciones. Se quitan de la tabla las columnas Comprador, Origen, Entrega y Atención. El contenedor mantiene `overflow-x-auto` y la tabla no fuerza un ancho mínimo que obligue a scroll en escritorio.
- **S2 — Acciones en su columna.** La última columna, «Acciones», tiene un solo botón «Ver detalle» por fila (alineado a la derecha) que abre el modal del pedido. Si el pedido no tiene ítems operativos, el botón igual abre el modal con el detalle.
- **S3 — Lo que sale de la tabla se ve en el modal.** El modal conserva el detalle del pedido, pagos y los grupos Admin/Proveedor con sus acciones de entrega; suma Comprador, Origen y Atención (además de Estado, Total y Cliente) para no perder información.
- **S4 — Actualización de asserts declarada.** `tests/admin/categorias-home-pedidos-toast-ui.test.ts` esperaba `/Ver \/ Entregar/` y `tests/admin/orders-unified-ui.test.ts` esperaba `Entrega</th>` en la tabla: se actualizan para exigir «Ver detalle» y la nueva estructura de cabeceras (Pedido, Cliente, Estado, Total, Acciones). Motivo: el dev pidió limpiar la tabla y renombrar la acción a «Ver detalle».
- Vuelta atrás: revertir el commit de esta unidad.
- Riesgo: ninguno (`Risk: none`); es UI interna del admin, sin cambios de DTO, rutas, base ni auth.

## Tasks

- [ ] T1 — S1, S2 — limpiar cabeceras/filas y mover la acción a la columna Acciones con botón «Ver detalle».
- [ ] T2 — S3 — mostrar Comprador, Origen y Atención en el modal de detalle.
- [ ] T3 — S4 — actualizar tests declarados, correr tests focales y `sdd:verify`.

## Log

- **L1** — Pedido original (2026-12-31) y respuestas de AskQuestion citados en Specs. En local se midió la tabla anterior: contenedor 846 px vs tabla 1027 px con 9 columnas, con scroll horizontal y botón dentro de la columna Entrega.
