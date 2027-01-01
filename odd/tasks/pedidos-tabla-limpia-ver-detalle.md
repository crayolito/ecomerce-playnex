# pedidos-tabla-limpia-ver-detalle — tabla de pedidos sin columnas apretadas y acción «Ver detalle»

Objetivo: dejar `/admin/pedidos` legible en una sola pasada: tabla solo con Pedido (código + fecha), Cliente, Estado, Total y Acciones; el resto de los datos (Comprador, Origen, Atención) y las acciones de entrega pasan al modal que abre el botón «Ver detalle» de la columna Acciones.

Paths: src/features/admin/components/admin-orders-table.tsx, tests/admin/categorias-home-pedidos-toast-ui.test.ts, tests/admin/orders-unified-ui.test.ts, odd/tasks/pedidos-tabla-limpia-ver-detalle.md
Estado: cerrada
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

- [x] T1 — S1, S2 — limpiar cabeceras/filas y mover la acción a la columna Acciones con botón «Ver detalle».
- [x] T2 — S3 — mostrar Comprador, Origen y Atención en el modal de detalle.
- [x] T3 — S4 — actualizar tests declarados, correr tests focales y `sdd:verify`.

## Log

- **L1** — Pedido original (2026-12-31) y respuestas de AskQuestion citados en Specs. En local se midió la tabla anterior: contenedor 846 px vs tabla 1027 px con 9 columnas, con scroll horizontal y botón dentro de la columna Entrega.

- **L2** — Verificación (2026-01-01): `typecheck`, `lint`, `arch`, `unit`, `build` y suites `test:*` en verde (incl. `test:admin`). Postgres de pruebas (`playnex-pg-test`) tardó en recuperarse de un apagado sucio; una vez listo, el recibo salió limpio.

```
=== RECIBO SDD ===
tree 2c0c94b7cd9cd50442ad77f1b57c0062a5af35aa
head 2a9b015e9ff655f3684f05287788ccb8d9f83631
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node .cursor/scripts/sdd/kit-self-test.mjs
build: exit 0 · npm run build
test:pg-db-integration: exit 0 · node scripts/pg-test-preflight.mjs --require --run "node --test scripts/pg-test-db.integration.test.mjs"
test:cuenta: exit 0 · npm run test:cuenta
test:email: exit 0 · npm run test:email
test:theme: exit 0 · npm run test:theme
test:vemper: exit 0 · node scripts/run-vemper-tests.mjs
test:pg: exit 0 · npm run test:pg
test:entrega: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:entrega"
test:pagos: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:pagos"
test:antifraude: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:antifraud"
test:admin: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:admin-suite"
test:storefront: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:storefront"
test:checkout: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:checkout"
test:acceso: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:acceso"
test:ops: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:ops"
test:paginas: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:paginas"
test:home-editable: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:home-editable"
test:migrations: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:migrations"
test:catalogo: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:catalogo"
test:pg-isolation: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:pg-isolation"
escrito /root/proyectos/ecommerce/.sdd/receipt.json
==================
```

- **L3** — Commit de unidad `b235d7a` en `feat/pedidos-tabla-limpia-ver-detalle` (4 archivos; es UI interna del admin, `Risk: none`).
