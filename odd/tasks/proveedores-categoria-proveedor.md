# proveedores-categoria-proveedor — categoría local con el nombre del proveedor cuando el ítem no trae categorías

Objetivo: en «Traer todos los productos», cuando un ítem válido del espejo no declara categorías del proveedor (`category_external_ids` vacío, p. ej. ZonaMovie), crear o reutilizar una categoría local con el nombre del proveedor (`display_name`) y asignarla al producto, sin pisar categorías ya elegidas. Branch: `main`. Runner: `node scripts/run-vemper-tests.mjs`.

Paths: src/features/vemper/**, tests/vemper/**
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-18 sha256:ea7adbb74ed4 (sellado por agente; dev dijo: "cuando no traiga categorias ? se va auto crear un caeogiro con el nombre de ese proveedor enteinde nove ? ya si el cleinte despues lo mueve de cateogira lo pone en otro su problema pero ya hemos cumplido quedo claro ?")

## Specs

- **S1** — Pedido del dev (textual): «cuando no traiga categorias ? se va auto crear un caeogiro con el nombre de ese proveedor enteinde nove ? ya si el cleinte despues lo mueve de cateogira lo pone en otro su problema pero ya hemos cumplido quedo claro ?» y «que paso continua».
- **S2** — Regla de importación (derivada de S1): en `importAllProviderProducts`, si el ítem del espejo tiene `category_external_ids` vacío, resolver la categoría local fallback con el nombre del proveedor (`provider_accounts.display_name`, p. ej. «ZonaMovie»), creándola `status='hidden'` si no existe una local con el mismo slug o nombre (reutilizar sin duplicar). Todos los ítems sin categoría del mismo proveedor comparten esa misma categoría; un producto existente solo la recibe si su `category_id` está vacío (no-pisado vigente). Supuestos: el nombre sale de `display_name` del proveedor; el slug base se normaliza con `categorySlugBase` y se desambigua con `uniqueCategorySlug`.
- **S3** — Tests de integración BD en `tests/vemper/provider-import-all.test.ts`: ítems sin categoría del proveedor crean la categoría oculta con el `display_name` y la asignan; varios ítems la comparten y una segunda corrida reutiliza la existente; los tests existentes de categorías del proveedor siguen verdes.

## Tasks

- [x] T1 — S2–S3 — inline — done — Resolver categoría fallback del proveedor en el import masivo + tests de integración BD.

## Log

- L1 (2026-12-18): Pedido textual del dev: «cuando no traiga categorias ? se va auto crear un caeogiro con el nombre de ese proveedor enteinde nove ? ya si el cleinte despues lo mueve de cateogira lo pone en otro su problema pero ya hemos cumplido quedo claro ?» + «que paso continua».
- L2 (2026-12-18): Implementación T1. `importAllProviderProducts` toma `account.displayName` (fallback `provider`) y `resolveLocalCategory` usa una clave `provider:<provider>` cuando `category_external_ids` está vacío: reutiliza la categoría local por slug/nombre o crea una `status='hidden'` con el nombre del proveedor; la asigna al producto nuevo y, en producto existente, solo si `category_id IS NULL` (`assignCategoryIfEmpty`). Tests nuevos en `tests/vemper/provider-import-all.test.ts` (RED observado con 0 categorías creadas / `category_id` null; GREEN 6/6). Suites: `run-vemper-tests` 296/296; `run-admin-tests` 311/311; `typecheck` verde; `eslint` sin errores; `arch-guard` 0 errores. Datos local QA: categoría `ZonaMovie` (`slug=zonamovie`, `hidden`) creada y asignada a los 40 productos de ZonaMovie que estaban sin categoría (0 productos sin categoría restantes). `Risk: item 3` (cambio de comportamiento en mutación admin de import masivo; sin cambio de esquema ni de contrato externo). `📚 Referencias cargadas: database/SKILL.md, verificacion/SKILL.md`.
- L3 (2026-12-19): Verificación y cierre. Recibo SDD **27/27 verde** sobre el árbol stageado `15dc5f0f5c5c` (head `48af610`) con `env -u NODE_ENV NEXT_PUBLIC_APP_URL=https://playnexstore.com npm run sdd:verify` (exit 0); commit `87aa204`. Nota ambiental: el shell exporta `NODE_ENV=development` y `.env.local` tiene `NEXT_PUBLIC_APP_URL=http://localhost:3000`, lo que hacía fallar build/prerender y gates con estado compartido; con `env -u NODE_ENV` y URL pública de producción los 27 gates pasan.

=== RECIBO SDD ===
tree 15dc5f0f5c5cb40942453aea582fb7bf2e220e47
head 48af61050167a85c0a1834dbffac1870f4ea25bf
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
