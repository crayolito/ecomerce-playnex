# pedidos-admin-filtros-alta — pedidos: layout, filtros, origen, alta manual y entregas integradas

Objetivo: corregir el layout de `/admin/pedidos`, agregar filtros por proveedor/producto/comprador/origen, registrar origen del pedido y alta manual por admin (migración 0038), e integrar entregas manuales dentro de Pedidos. Branch: `feat/pedidos-admin-filtros-alta`. Runner: `npm run test:admin-suite` + `test:entrega` + `test:migrations`.

Paths: src/app/(admin)/admin/pedidos/**, src/features/admin/application/list-orders.ts, src/features/admin/application/get-order.ts, src/features/admin/application/create-manual-order.ts, src/features/admin/data/orders.ts, src/features/admin/data/order-detail.ts, src/features/admin/data/manual-order.ts, src/features/admin/actions/orders.ts, src/features/admin/components/admin-orders-table.tsx, src/features/admin/components/admin-order-drawer.tsx, src/features/admin/components/admin-manual-order-modal.tsx, src/features/admin/components/admin-entregas-view.tsx, src/features/admin/components/admin-sidebar.tsx, db/migrations/0038_pedidos_origen_alta_manual.sql, db/schema.sql, .cursor/skills/database/schema/**, tests/admin/**
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 291ae5bf
Aprobado por dev: 2026-12-18 sha256:be3651962da6 (sellado por agente; dev dijo: "Implement the plan as specified")

## Specs

- **S1** — Pedido del plan: «F4 — Pedidos: layout, filtros, origen y alta manual (`pedidos-admin-filtros-alta`)».
- **S2** — Layout: envolver `OrdersData`/`AdminOrdersTable` en `ADMIN_PAGE_CLASS` para que la sección deje de ocupar todo el ancho y comparta la columna centrada.
- **S3** — Filtros nuevos (sin migración): extender `listOrders` (`strictObject`: `provider`, `productId`, `buyerType`, `origin`) y `orders.ts` (EXISTS sobre `order_items` → `product_variants.provider_variant_id` → `provider_variants.provider`, y por `product_id`/variante; `orders.buyer_type`; `orders.origin`). Actualizar DTO, `admin-orders-table.tsx` y tests de listado; paginación keyset intacta.
- **S4** — Origen del pedido: migración `0038`: `orders.origin text NOT NULL DEFAULT 'storefront' CHECK (origin IN ('storefront','admin'))`, `orders.created_by_admin_id uuid REFERENCES users(id)`. Mostrar origen en tabla/filtro/drawer.
- **S5** — Alta manual de pedidos por admin: nueva server action + caso de uso que reutiliza la resolución de precios del servidor existente (`resolveUnitPrice`, variantes por audiencia/moneda, sin confiar en precios del cliente), reserva stock propio, crea pedido/ítems, registra `origin='admin'` y `created_by_admin_id`, authz admin + auditoría (`audit_log`). Formulario en pedidos con cliente/invitado, moneda, ítems y cantidades; errores RFC 9457. No duplicar lógica de pricing ni tocar checkout.
- **S6** — Entregas manuales dentro de Pedidos: renderizar la cola (`listAdminDeliveryQueue`/`AdminEntregasView`) como sección dentro de `/admin/pedidos`; quitar el ítem `Entregas manuales` del sidebar conservando la ruta `/admin/entregas-manuales`.
- **S7** — Tests: listado con filtros nuevos, alta manual (validaciones, precios servidor, atomicidad con ítems), detalle con origen, y ajustes a tests existentes si cambian aserciones. `Risk: item 1 (migración 0038) + item 2 (authz admin y stock) + item 3 (formato DTO de orders)`.

## Tasks

- [x] T1 — S1–S7 — inline — done — Migración 0038 + schema/índice + filtros/DTO + alta manual + layout + sidebar + entregas integradas + tests.

## Log

- L1 (2026-12-17): Plan autorizado «Implement the plan as specified» F4.
- L2 (2026-12-18): Implementación completa de S1–S7 (migración 0038, filtros por proveedor/producto/comprador/origen con keyset intacto, alta manual con precios de servidor y reserva de stock atómica, layout con `ADMIN_PAGE_CLASS`, entregas manuales integradas en `/admin/pedidos` y ítem `Entregas manuales` fuera del sidebar). Verificación: `npm run typecheck` OK; `npm run test:migrations` OK (AC-T5 completo); `npm run test:admin-suite` 308/308; `npm run test:entrega` 93/93; `npm run test:admin` OK; tests nuevos `tests/admin/orders-list-filters.test.ts` + `tests/admin/manual-order.test.ts` 8/8. `Risk: item 1 (migración 0038) + item 2 (authz admin y stock) + item 3 (formato DTO de orders)`. Recibo SDD en el commit de la unidad.
- L3 (2026-12-18): Recibo de unidad verde 26/26 (`NEXT_PUBLIC_APP_URL=https://playnexstore.com`, `.env.local` con localhost no se tocó) → commit de unidad `e0b0e97` en `feat/pedidos-admin-filtros-alta`. La unidad supera la guía de 400 líneas (2151 stageadas, 80 archivos): incluye migración 0038 + schema/índice regenerados (56 archivos de índice de esquema por cambio de cabecera a 0038 y reordenamiento de columnas de `categories`), filtros/keyset, alta manual con su modal, integración de entregas, tests y documento ODD; no se partió artificialmente para no separar tests/docs del comportamiento. Flakes declarados del proyecto que aparecieron durante la verificación y se re-corrieron sin modificar los tests: `tests/paginas/sanitize-perf.test.ts` (p95 ~200 ms > 100 ms por pausas de GC/CPU; pasó 3/5 en aislamiento y en la corrida final verde) y `tests/admin/email-templates-data.test.ts` ("dos publishes con el mismo expectedVersion", pasó 7/7 aislado y `test:admin-suite` 308/308 en re-corrida).
- L4 (2026-12-18): Merge `--no-ff` a `main` (`0c3eda7` → merge commit `d22c1d7`) verificado con recibo 26/26 sobre el árbol del merge (`df201ba`, idéntico al verificado). Rama `feat/pedidos-admin-filtros-alta` borrada tras el merge.
=== RECIBO SDD ===
tree df201ba26f9c4bd1be2309a76d4061d2a6bc3c9f
head 0c3eda7813854dd6b99bda0ecbb7a9722325ae5d
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node --test .cursor/scripts/sdd/*.test.mjs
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
test:observabilidad-db: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:observabilidad-db"
escrito /root/proyectos/ecommerce/.sdd/receipt.json
==================

📚 Referencias cargadas: database/SKILL.md, constitution-fases.mdc, verificacion/SKILL.md, git-espacio.mdc, odd-kit.mdc, engram.mdc
