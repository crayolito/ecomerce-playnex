# kit-sdd-sync — sincronización del kit SDD (.cursor)

Paths: .cursor/rules/**, .cursor/skills/**, .cursor/scripts/**, .cursor/agents/**, .cursor/INICIO.md
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-22 sha256:99fcee77abdc (sellado por agente; dev dijo: "Kit aparte + mi unidad (Recomendado)")

## Specs

### S1 — Commit del sync del kit como unidad aparte

Pedido textual (decisión del dev ante árbol sucio con dos unidades mezcladas): «Kit aparte + mi unidad (Recomendado)» — primero un commit `chore(kit)` con los archivos `.cursor/**` (reglas compactadas, skills nuevas en `_shared/odd/`, `corto.mjs` y tests del kit, `verify-receipt.mjs`), después la unidad `antifraude-pagina-propia-y-miniaturas` con su recibo.

- El contenido del kit fue generado/actualizado por el propio kit (upgrade del stack), no por esta feature; el commit es de registro, sin cambios de código de producto.
- El gate `pre-commit` dispara sobre `frontend.md` (menciona `dangerouslySetInnerHTML` en su texto de seguridad): este doc lista los globs de `.cursor/` para que el gate lo acepte.

## Tasks

- [x] T1 · `git add .cursor` + commit `chore(kit)`, luego la unidad de la feature con `npm run sdd:verify`.

## Log

- L1 — Pedido original (verbatim): «Kit aparte + mi unidad (Recomendado)» (selección del dev en la pregunta sobre cómo manejar los commits con el árbol sucio).
- L2 — Kit validado por `npm run sdd:verify` (incluyó build y todas las gates sensibles) con `NEXT_PUBLIC_APP_URL=https://playnexstore.com` temporal; commit `f28202d chore(kit): sincroniza reglas, skills y scripts del kit SDD`.

=== RECIBO SDD ===
tree 0e41138dbceff7ba86ada96f0422edcd2255b539
head f45e639377d6d640f72ebb15bd0713170611412a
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
==================

Risk: none — solo documentación del kit; sin código de producto, BD, auth ni contratos.
