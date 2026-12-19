# admin-proveedores-limpio — proveedores sin diagnósticos pesados y tarjetas con intervalo editable

Objetivo: limpiar `/admin/proveedores`: quitar de la tarjeta los bloques de diagnósticos (últimas corridas, espejo top 50, últimas llamadas), dejar de cargarlos en la lectura admin y exponer la frescura/intervalo de sync editable directamente en la tarjeta usando la action existente auditada. Branch: `feat/admin-proveedores-limpio`. Runner: `npm run test:vemper`, `npm run test:admin-suite`.

Paths: src/features/vemper/components/**, src/features/vemper/application/admin-providers.ts, src/features/vemper/data/admin-providers.ts, src/features/vemper/actions/update-provider-settings.ts, tests/vemper/**
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-19 sha256:86546d8609c2 (sellado por agente; dev dijo: "Implement the plan as specified")

## Specs

- **S1** — Pedido del dev (auditoría aprobada, «Decisiones»): «Quitar diagnósticos pesados; mantener frescura/intervalo editables directamente en las tarjetas de proveedor.» Concretado en el plan aprobado (Ola 1 / F3): en `admin-provider-card.tsx` eliminar los bloques «Últimas corridas de sync», «Espejo del catálogo (top N)» y «Últimas llamadas al proveedor (N)»; en `getAdminProviders` dejar de cargar `runs`, `variants`, `requests` (esas queries solo alimentaban los bloques eliminados). Conservar en la tarjeta: badges de estado (Sync en curso/vencido/al día, saldo desconocido/bajo, habilitado/deshabilitado), avisos fail-closed de saldo, saldo, umbral editable, vinculadas, último sync, frescura, «Traer todos los productos» y umbral editable.
- **S2** — Plan aprobado: la frescura/intervalo es editable directamente en la tarjeta (input numérico 30–480 min + botón Guardar) usando la action existente `updateProviderSettingsAction` (`provider.settings.update`, ya auditada con rate limit y validación Zod `syncIntervalMinutes` 30–480) y persistiendo en `provider_accounts.sync_interval_minutes`; si la UI recibe un valor inválido local lo reporta con `onError` y el servidor vuelve a validar (nunca confiar en el cliente). Se agrega test de integración BD que actualiza el intervalo y verifica persistencia + audit, y que un intervalo inválido es rechazado.
- **S3** — Ajuste de specs declarado (constitución → Anti-invención / Specs): los tests existentes `tests/vemper/admin-providers.test.ts` («la lectura no expone variantes de otro proveedor», «E-1: últimas provider_requests sin payloads ni credenciales en el DTO», «E-3: visible=false cuando la vista oculta y true cuando publica») verificaban diagnósticos a través de `getAdminProviders`, que por S1 deja de exponerlos. Se adaptan para ejercitar directamente las funciones de data layer que siguen existiendo (`loadMirrorVariants`, `listRecentProviderRequests`) conservando exactamente sus aserciones de seguridad y visibilidad; el test de render de `AccountCard` de `admin-provider-register-ui.test.ts` deja de pasar las props eliminadas (`runs`, `variants`, `requests`). No se relaja ninguna aserción funcional.
- **S4** — Riesgo: item 3 acotado (se retira contrato interno `AdminProvidersView.runs/variants/requests` y props de `AccountCard`, consumidos solo por la pantalla admin; sin cambios de esquema; mutación existente reutilizada). Test nuevo en `tests/vemper/admin-provider-register-ui.test.ts` (render sin bloques de diagnóstico, input de intervalo + guardar) y fuente para la llamada a la action.

## Tasks

- [x] T1 — S1 — inline — hecho — Quitar bloques de diagnóstico de la tarjeta y carga en `getAdminProviders`; adaptar tests E-1/E-3/aislamiento (S3).
- [x] T2 — S2 — inline — hecho — Input+guardar intervalo en tarjeta; tests de render y de integración BD de actualización/validación/audit.

## Log

- L1 (2026-12-18): Pedido aprobado por el dev: «ok esta todo claro haremos un plan veremo si podemos trabjar mas rapido en paralelo con agente y terminar rapdio lo que veas prudente para lanzarlo y avanzar rapdio correctamente eso si no se te olvide cumplir .cursor a loq ue correspon no te pido que se rompan las cosas si algun flujo eta comproveonn en lo que toque tomarlo enunc para que no se rompa cositas asi» y «Implement the plan as specified».

- L2 (2026-12-19): Implementación T1–T2 con TDD. RED observado en `tests/vemper/admin-provider-register-ui.test.ts` (el render fallaba al quitar props de diagnóstico y faltaban input/guardar intervalo). **T1**: `AccountCard` sin bloques «Últimas corridas de sync», «Espejo del catálogo (top N)» ni «Últimas llamadas al proveedor»; `AdminProvidersView`/`getAdminProviders` dejan de cargar `runs`, `variants`, `requests`; tarjeta compactada a saldo, último sync OK, vinculadas y frescura. Tests E-1/E-3/aislamiento adaptados a `listRecentProviderRequests` y `loadMirrorVariants` conservando aserciones. **T2**: input numérico `Intervalo de sync (min)` (30–480) + botón «Guardar intervalo» en la tarjeta; valida en cliente con `onError` y llama `updateProviderSettingsAction({ provider, syncIntervalMinutes })` (servidor revalida con Zod, audita `provider.settings.update` y rate-limiting); test de integración BD cubre persistencia, audit y rechazo de 5/481/30.5 sin escritura. Suites: `node --test tests/vemper/admin-provider-register-ui.test.ts` 12/12, `node --test tests/vemper/admin-providers.test.ts` 10/10, `npm run test:admin-suite` 316/316, `npm run typecheck` verde. `Risk: item 3` acotado (se retira contrato interno `runs/variants/requests` consumido solo por `/admin/proveedores`; sin cambios de esquema; mutación existente reutilizada).

=== RECIBO SDD ===
tree 20005348bb9268c0d8dd390f0208f28116c98c4a
head c7058c42f1664aff83251b405b4c5c61e836ab61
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
