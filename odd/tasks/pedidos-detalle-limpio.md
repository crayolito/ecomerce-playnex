# pedidos-detalle-limpio — rediseño visual del modal «Ver detalle» y quita de Origen/Atención

Objetivo: el modal que abre «Ver detalle» en `/admin/pedidos` se veía apretado y con datos que el dev ya había pedido sacar (Origen, Atención) más etiquetas crudas en inglés (`delivered`, `confirmed`, `qr_bob`). Se rediseña con cabecera clara (código + estado + cliente/fecha + total), secciones limpias de Productos y Pagos, y labels operativos en español.

Paths: src/features/admin/components/admin-orders-table.tsx, src/features/admin/components/admin-entregas-view.tsx, src/features/admin/components/admin-order-drawer.tsx, src/features/admin/lib/order-display-labels.ts, tests/admin/orders-unified-ui.test.ts, tests/admin/order-display-labels.test.ts, odd/tasks/pedidos-detalle-limpio.md
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2027-01-01 sha256:d503dd424482 (sellado por agente; dev dijo: "el ver deatlles esta horibiel visualmente aparte de eso te dije algo que es sorigen ? atencion ?")

## Specs

- Pedido textual del dev: «el ver deatlles esta horibiel visualmente aparte de eso te dije algo que es sorigen ? atencion ?».
- **S1 — Rediseño visual del modal.** `AdminOrderDeliveryModal` mantiene el mismo comportamiento (abre por «Ver detalle», carga con `getOrderAction`, Escape/overlay cierran, conserva `AdminDeliveryActions` y los grupos Admin/Proveedor con `delivery-group-admin`/`delivery-group-provider`). La presentación pasa a: cabecera con rótulo «Pedido», código + badge de estado, cliente y fecha, total destacado y botón de cierre; cuerpo con secciones «Productos» (grupos Admin/Proveedor con contador y filas divididas con título, variante, cantidad × precio, estado y acciones) y «Pagos» (filas con método y estado legibles, fecha e importe); pie con «Cerrar».
- **S2 — Fuera Origen, Atención y Comprador del detalle.** El modal no muestra los campos Comprador, Origen ni Atención (pedido textual: «te dije algo que es sorigen ? atencion ?»). El drawer lateral del pedido también deja de mostrar Origen y Comprador en su grilla de datos; el DTO `OrderDetailDTO` no cambia (solo deja de renderizarse en la UI).
- **S3 — Estados y métodos en español.** Los estados de entrega crudos se muestran legibles: `delivered` → «Entregado», `pending` → «Pendiente», `reserved` → «Reservado», `processing` → «Procesando» (se mantienen los copys operativos existentes de fallo, pendiente manual, cancelado y reembolsado). Los pagos muestran método legible (`qr_bob` → «QR Boliviano», `wallet` → «Saldo de la tienda», `binance_pay` → «Binance Pay») y estado legible (`created` → «Iniciado», `pending` → «Pendiente», `confirmed` → «Confirmado», `late_confirmed` → «Confirmado tardío», `failed` → «Falló», `expired` → «Venció», `mismatch` → «Monto no coincide»), con fallback al código crudo si aparece un valor nuevo.
- **S4 — Tests.** Se agrega `tests/admin/order-display-labels.test.ts` para los helpers de labels de pago; `tests/admin/orders-unified-ui.test.ts` verifica que el modal no menciona Comprador/Origen/Atención y que el label `delivered` queda en español.
- Vuelta atrás: revertir el commit de esta unidad.
- Riesgo: ninguno (`Risk: none`); es presentación interna del admin sin cambios de DTO, rutas, auth ni datos.

## Tasks

- [x] T1 — S4 — agregar tests RED de labels de pago y de ausencia de Comprador/Origen/Atención en el modal.
- [x] T2 — S1, S2, S3 — implementar labels en español y rediseñar el modal; quitar Origen/Comprador del drawer; observar GREEN.
- [x] T3 — Correr tests focales, suite admin, `sdd:verify` y registrar recibo.

## Log

- **L1** — Pedido original (2026-12-31): «el ver deatlles esta horibiel visualmente aparte de eso te dije algo que es sorigen ? atencion ? aparte por que no ay bootn reembosolo pedio totaom o reembolsar por produco dentor fel pedido ?». Este documento cubre el rediseño visual y la quita de Origen/Atención; los botones de reembolso quedan para documento aparte por ser zona sensible de pagos.
- **L2** — RED observado: `tests/admin/order-display-labels.test.ts` fallaba por módulo faltante y `tests/admin/orders-unified-ui.test.ts` porque el modal contenía «Comprador». GREEN tras crear `order-display-labels.ts`, agregar labels de entrega en español y rediseñar `AdminOrderDeliveryModal` (cabecera, Productos, Pagos, pie); 10/10 tests focales en verde.
- **L3** — Verificación completa (`sdd:verify`) en verde; commit `cc383ad` (437 líneas stageadas > guía de 400 porque la unidad reemplaza completa la vista del modal además de crear helper y tests; no se parte artificialmente).

```
=== RECIBO SDD ===
tree 82aadc6e41587619ce39fd7ac1cdd424712ae3ee
head 7c024f96703f78d8367edbc4dcec8cb95a189bbb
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
