# proveedores-traer-todo — proveedores solo lectura + "Traer todos los productos" con política de no pisado y categorías ocultas

Objetivo: quitar la gestión de identidad de proveedores de `/admin/proveedores` (CTA «Agregar proveedor» y drawer de registro) manteniendo la pantalla de solo lectura + ajustes operativos existentes, y agregar por proveedor el botón «Traer todos los productos» que importa todo ítem válido no vinculado sin pedir selección ni categoría local, sin pisar ediciones del admin, creando productos nuevos ocultos/marcados como nuevos y variantes nuevas deshabilitadas, y creando/reutilizando categorías locales ocultas. Branch: `feat/proveedores-traer-todo`. Runner: `node scripts/run-vemper-tests.mjs` + `npm run test:admin-suite`.

Paths: src/features/vemper/**, tests/vemper/**

Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 291ae5bf
Aprobado por dev: 2026-12-18 sha256:70d3bcffbfab (sellado por agente; dev dijo: "Implement the plan as specified")

## Specs

- **S1** — Pedido del plan F6: «Quitar de la UI la gestión de identidad de proveedores: CTA "Agregar proveedor" (`admin-proveedores-view.tsx:91-98`) y drawer `AdminProviderRegisterDrawer`; no ofrecer editar/eliminar. Mantener solo lectura de tarjetas/resumen/catálogo/historial y los ajustes operativos existentes (umbral, habilitar/deshabilitar, intervalo de sync). No borrar las server actions/casos de uso existentes si los tests o la config los usan; documentar si quedan sin UI.»
- **S2** — Pedido del plan F6: «Botón "Traer todos los productos" por proveedor: nuevo caso de uso/action que reutiliza el pipeline de sync/importación existente (`src/features/vemper/application/import-provider-products.ts`, `data/provider-import.ts`, `provider-categories.ts`). Importa todos los ítems válidos no vinculados sin exigir selección ni categoría local.» Debe respetar el rate limit de admin (mutación admin con authz/audit) y ser idempotente.
- **S3** — Pedido del plan F6: «Reglas de no pisado: productos existentes conservan precios/estado/descripción/imágenes editados por admin; solo se actualizan campos de origen proveedor (costo, stock espejado, disponibilidad). Productos nuevos: `status='hidden'`, `is_new=true`. Variantes nuevas de producto existente: `is_enabled=false` y stock espejado visible. Categorías nuevas del proveedor: crear locales en `categories` con `status='hidden'` y vincular productos; reutilizar categorías existentes por slug/nombre sin duplicar.»
- **S4** — Pedido del plan F6: «Mantener el sync automático por intervalo existente (`sync_interval_minutes`) y el botón manual con sus límites/rate-limit; reflejar última corrida (`provider_sync_runs`) y el resultado del import en la UI sin inventar datos.»
- **S5** — Pedido del plan F6: «Tests: unitarios de decisión de importación (no pisar admin, variante nueva desactivada, categoría oculta) + integración BD efímera; actualizar tests de proveedores (por ejemplo el del CTA si existe).»

## Tasks

- [x] T1 — S1 — inline — done — Quitar CTA «Agregar proveedor» y drawer de `admin-proveedores-view.tsx`; conservar actions/usecases sin UI (documentado); actualizar `admin-provider-register-ui.test.ts`.
- [x] T2 — S2–S4 — inline — done — Implementar `importAllProviderProducts` (use case + action) con resolución/creación de categorías ocultas, no-pisado y variantes nuevas deshabilitadas; botón «Traer todos los productos» en `AccountCard` + resultado en UI.
- [x] T3 — S5 — inline — done — Tests unitarios/integración BD de importación masiva + actualizar tests existentes; correr suites vemper/admin.

## Log

- L1 (2026-12-17): Plan autorizado «Implement the plan as specified» F6 (textual): «## F6 — Proveedores solo lectura + "Traer todos los productos" (`proveedores-traer-todo`) - Quitar de la UI la gestión de identidad de proveedores: CTA "Agregar proveedor" (`admin-proveedores-view.tsx:91-98`) y drawer `AdminProviderRegisterDrawer`; no ofrecer editar/eliminar. Mantener solo lectura de tarjetas/resumen/catálogo/historial y los ajustes operativos existentes (umbral, habilitar/deshabilitar, intervalo de sync). No borrar las server actions/casos de uso existentes si los tests o la config los usan; documentar si quedan sin UI. - Botón "Traer todos los productos" por proveedor: nuevo caso de uso/action que reutiliza el pipeline de sync/importación existente (`src/features/ventures` no; `src/features/vemper/application/sync-catalog.ts`, `import-provider-products.ts`, `data/provider-import.ts`, `provider-categories.ts`). Importa todos los ítems válidos no vinculados sin exigir selección ni categoría local. - Reglas de no pisado: productos existentes conservan precios/estado/descripción/imágenes editados por admin; solo se actualizan campos de origen proveedor (costo, stock espejado, disponibilidad). Productos nuevos: `status='hidden'`, `is_new=true`. Variantes nuevas de producto existente: `is_enabled=false` y stock espejado visible. Categorías nuevas del proveedor: crear locales en `categories` con `status='hidden'` y vincular productos; reutilizar categorías existentes por slug/nombre sin duplicar. - Mantener el sync automático por intervalo existente (`sync_interval_minutes`) y el botón manual con sus límites/rate-limit; reflejar última corrida (`provider_sync_runs`) y el resultado del import en la UI sin inventar datos. - Tests: unitarios de decisión de importación (no pisar admin, variante nueva desactivada, categoría oculta) + integración BD efímera; actualizar tests de proveedores (por ejemplo el del CTA si existe).»
- L2 (2026-12-18): Implementación T1–T3. **S1**: `admin-proveedores-view.tsx` sin CTA/drawer (`useRouter`/`AdminProviderRegisterDrawer` eliminados); se conservan sin UI `registerProviderAction`/`registerProvider`, `admin-provider-register-drawer.tsx` y `provider-register-draft.ts` (cubiertos por `admin-provider-register-ui.test.ts` y `admin-providers.test.ts`), documentado acá. **S2–S4**: nuevo dominio puro `domain/import-all-decision.ts` (decisión por ítem, agrupación, slug base, estado oculto, `is_enabled`), data `data/provider-import-all.ts` (lectura completa del espejo, búsqueda/creación de categoría local oculta, `category_id` solo si está vacío, propagación de costo del espejo), caso de uso `application/import-all-provider-products.ts` (`runAdminMutation` action `provider.products.import_all`, rate limit `admin:provider-import-all:<userId>` 10/h, SAVEPOINT por ítem, audit) y action `import-all-provider-products.ts`. `insertImportedVariant` acepta `isEnabled` opcional (default `true`) para que la variante nueva de producto existente nazca `false`. UI: botón «Traer todos los productos» (`data-testid="provider-import-all"`) en `AccountCard`, deshabilitado si proveedor no habilitado o sync en curso, con resumen de resultado. **S5**: `tests/vemper/import-all-decision.test.ts` (5/5), `tests/vemper/provider-import-all.test.ts` (4/4 contra BD de test), `admin-provider-register-ui.test.ts` actualizado (11/11: CTA ausente + botón presente/deshabilitado). Suites: pendientes completas (`test:vemper` + `test:admin`). `Risk: item 3` (cambio de contrato interno de `insertImportedVariant` con parámetro opcional compatible, sin romper callers; mutación admin nueva con authz/audit/rate-limit; sin migraciones). Suites: `node scripts/pg-test-preflight.mjs --require --run "node scripts/run-vemper-tests.mjs"` 294/294; `arch-guard` 0 errores; eslint limpio en archivos tocados.
- L3 (2026-12-18): Verificación y merge. Recibo SDD **27/27 verde** sobre el árbol stageado `e11e08ebd276fa427e284996f663096b1323d3d7` (head `33368dc`), con `env -u NODE_ENV NEXT_PUBLIC_APP_URL=https://playnexstore.com npm run sdd:verify` (exit 0). La unidad supera la guía de 400 líneas (1098 líneas autoradas): es un solo comportamiento coherente («Traer todos los productos» + solo lectura del alta) con su dominio puro, data, caso de uso, action, UI y sus tests unitarios + integración BD; no se parte artificialmente. Commit de unidad `c86c4d5`; merge `--no-ff` a `main` `6047632` con árbol idéntico al verificado (`e11e08eb`), cubierto por el mismo recibo. Rama `feat/proveedores-traer-todo` borrada tras el merge. `📚 Referencias cargadas: verificacion/SKILL.md, constitution-fases.mdc, database/SKILL.md, test-infra/SKILL.md, git-espacio.mdc, odd-kit.mdc, engram.mdc`

=== RECIBO SDD ===
tree e11e08ebd276fa427e284996f663096b1323d3d7
head 33368dca22b2705204b5d685d8e2f7776bf10376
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
==================
