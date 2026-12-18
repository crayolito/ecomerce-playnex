# productos-admin-ventana-stock — guard en drawer, stock numérico, inventario integrado

Objetivo: confirmación al descartar cambios del drawer de producto; stock_quantity por variante; integrar inventario de códigos en el detalle de producto. Branch: `feat/productos-admin-ventana-stock`. Runner: `npm run test:admin` + `test:catalogo` + `test:checkout` focal.

Paths: src/features/admin/components/admin-product-drawer.tsx, src/features/admin/components/admin-product-variants.tsx, src/features/admin/components/admin-drawer.tsx, src/features/admin/components/admin-product-table.tsx, src/features/admin/components/admin-products-view.tsx, src/features/admin/components/admin-inventory-view.tsx, src/features/admin/components/admin-sidebar.tsx, src/features/admin/hooks/use-unsaved-changes-guard.ts, src/features/admin/components/admin-unsaved-changes-guard.tsx, src/features/admin/data/catalog-schemas.ts, src/features/admin/data/catalog-admin-ops.ts, src/features/admin/lib/admin-product-draft.ts, src/features/admin/actions/variant-actions.ts, db/migrations/0037_variante_stock_numerico.sql, db/schema.sql, .cursor/skills/database/schema/**, tests/admin/**
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 291ae5bf
Aprobado por dev: 2026-12-18 sha256:5ce9475f7c00 (sellado por agente; dev dijo: "Implement the plan as specified")

## Specs

- **S1** — Pedido: drawer sensible — confirmar descarte (X/Esc/overlay/Cancelar) si hay cambios; campos requeridos claros. Reusar `useUnsavedChangesGuard` / `AdminUnsavedChangesGuard` de F1. `AdminDrawer` acepta `beforeClose` opcional.
- **S2** — Migración 0037: `product_variants.stock_quantity integer NULL CHECK (>=0)`. Actualizar `v_variant_availability`: para `manual_chat`, disponible si `stock_quantity IS NULL OR stock_quantity > 0`. `own_stock` y `provider_*` sin cambio de semántica.
- **S3** — Admin: editar stock_quantity en variantes manual_chat; mostrar stock en tabla (códigos available para own_stock; espejado para provider; numérico para manual). Integrar acceso a inventario de códigos desde el detalle/variantes del producto; quitar ítem «Inventario de códigos» del sidebar; conservar ruta `/admin/inventario`.
- **S4** — Destacado se mantiene. Tests. `Risk: item 1 (migración) + item 2 (disponibilidad checkout/catálogo)`.

## Tasks

- [x] T1 — S1–S4 — inline — done — Implementación + tests (pendiente commit/cierre del padre).

## Log

- L1 (2026-12-17): Plan autorizado «Implement the plan as specified» F3.
- L2 (2026-12-17): Implementación F3 — `AdminDrawer` con `beforeClose` (X/Esc/overlay/Cancelar) y `AdminProductDrawer` integrado con `useUnsavedChangesGuard` + `AdminUnsavedChangesGuard`; migración `0037_variante_stock_numerico.sql` (`stock_quantity integer NULL CHECK >=0`) + `v_variant_availability` (`manual_chat`: `stock_quantity IS NULL OR stock_quantity > 0`; `own_stock`/`provider_*` intactos) + `db/schema.sql` e índice de esquema; `catalog-schemas.ts`/`catalog-admin-ops.ts`/`admin-product-draft.ts` con `stockQuantity`; `AdminProductVariants` con input numérico (`manual_chat`), enlace a `AdminStockUnitsModal`/`AdminImportModal` (`own_stock`); tabla de productos con columna Stock; sidebar sin «Inventario de códigos» conservando `/admin/inventario`; tests `tests/admin/product-drawer-stock.test.ts`, `catalog-products-list.test.ts`, `admin-variant-fields-ui.test.ts`.
- L3 (2026-12-17): Verificación — `npm run sdd:verify` con `NEXT_PUBLIC_APP_URL=https://playnexstore.com` (el `.env.local` apunta a localhost y el guard de build lo rechaza; no se tocó `.env.local`): **26/26** gates verdes (incluye build y todas las suites de BD). Antes se limpió la BD local de tests (`playnex_test` y `playnex_int14_test`) de filas `acc-*` residuales de corridas previas de `content-actions.test.ts` (dump previo en `/tmp/playnex_*_content_pages_*.sql`); eso destrabó `test:paginas` (164/164). Suites focales: `test:admin-suite` 300/300, `test:catalogo` 107/107, `test:paginas` 164/164.
=== RECIBO SDD ===
tree d40a09da0cbcff7cbfd35a992186c926d45c7e60
head dc2143948e629aee267764f3e2af473782c6b4fa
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

- L4 (2026-12-17): Merge `--no-ff` a main `aa53e91` con recibo verde; rama borrada y feature cerrada.
