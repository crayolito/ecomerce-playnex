# pedidos-admin-filtros-alta — pedidos: layout, filtros, origen, alta manual y entregas integradas

Objetivo: corregir el layout de `/admin/pedidos`, agregar filtros por proveedor/producto/comprador/origen, registrar origen del pedido y alta manual por admin (migración 0038), e integrar entregas manuales dentro de Pedidos. Branch: `feat/pedidos-admin-filtros-alta`. Runner: `npm run test:admin-suite` + `test:entrega` + `test:migrations`.

Paths: src/app/(admin)/admin/pedidos/**, src/features/admin/application/list-orders.ts, src/features/admin/application/get-order.ts, src/features/admin/application/create-manual-order.ts, src/features/admin/data/orders.ts, src/features/admin/data/order-detail.ts, src/features/admin/data/manual-order.ts, src/features/admin/actions/orders.ts, src/features/admin/components/admin-orders-table.tsx, src/features/admin/components/admin-order-drawer.tsx, src/features/admin/components/admin-manual-order-modal.tsx, src/features/admin/components/admin-entregas-view.tsx, src/features/admin/components/admin-sidebar.tsx, db/migrations/0038_pedidos_origen_alta_manual.sql, db/schema.sql, .cursor/skills/database/schema/**, tests/admin/**
Estado: abierta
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
