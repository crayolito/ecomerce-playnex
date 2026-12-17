# categorias-admin — sección propia de categorías con descripción e imagen

Objetivo: sección `/admin/categorias` con CRUD de categorías (descripción + imagen por subida Cloudinary o URL). Branch: `feat/categorias-admin`. Runner: `npm run test:admin` + `test:migrations` + `test:catalogo`.

Paths: src/app/(admin)/admin/categorias/**, src/features/admin/components/admin-categories-view.tsx, src/features/admin/components/admin-category-manager.tsx, src/features/admin/components/admin-products-view.tsx, src/features/admin/components/admin-sidebar.tsx, src/features/admin/components/admin-nav-icons.tsx, src/features/admin/data/catalog-schemas.ts, src/features/admin/data/catalog-admin-ops.ts, db/migrations/0036_categorias_descripcion_imagen.sql, db/schema.sql, .cursor/skills/database/schema/**, tests/admin/**
Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 291ae5bf
Aprobado por dev: 2026-12-17 sha256:3349b020d0e7 (sellado por agente; dev dijo: "Implement the plan as specified")

## Specs

- **S1** — Pedido del plan: «si una propia secciond eberia tener algo bonito las categori» con descripción e imagen; «se puede subir un archvio para cludinary o poner una url» y «al ginla bd le inteirn la url».
- **S2** — Migración `0036_categorias_descripcion_imagen.sql`: `description text`, `image_url text` en `categories` (idempotente, mantiene `image_public_id`). Schema index regenerado.
- **S3** — Ruta `/admin/categorias` + ítem sidebar; botón Categorías en productos navega ahí. Formulario: nombre, slug, posición, estado, descripción, imagen (upload o URL → `image_url`).
- **S4** — Allowlist Zod + ops actualizados. Tests admin/migración. `Risk: item 1 (migración) + item 2 (admin authz existente)`.

## Tasks

- [x] T1 — S1–S4 — inline — done — Migración 0036 + schema/índice + Zod/ops + `/admin/categorias` + sidebar/link productos + tests (pendiente commit/cierre del padre).

## Log

- L1 (2026-12-17): Plan autorizado «Implement the plan as specified» F2.
- L2 (2026-12-17): T1 implementado. Migración `0036_categorias_descripcion_imagen.sql` (description + image_url, IF NOT EXISTS, down documentado). `db/schema.sql` (CREATE TABLE + schema_migrations `'0036'`) + `schema-index.mjs`. Schemas/ops con description/imageUrl (+ imagePublicId). Página `/admin/categorias` (`AdminCategoriesView`: tabla + drawer, URL o upload Cloudinary → image_url). Sidebar ítem Categorías; botón en productos → Link `/admin/categorias`. Tests: `tests/admin/catalog-categories.test.ts` (3/3). Verify: `npm run test:migrations` OK (PLAYNEX_TEST_DB=playnex_test); `catalog-categories` 3/3; `catalog-products-list` 7/7; `npm run typecheck` OK. Risk: item 1 (migración) + item 2 (admin authz existente). No Estado: abierta (padre cierra). Commit: pendiente del padre.

- L3 (2026-12-17): Commit de unidad + recibo verde. Estado: abierta.
