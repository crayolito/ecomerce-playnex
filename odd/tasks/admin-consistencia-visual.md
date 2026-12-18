# admin-consistencia-visual — consistencia visual de todo el admin

Objetivo: barrido visual de todas las pantallas de `src/app/(admin)/admin/**` para unificar contenedor de página (`ADMIN_PAGE_CLASS`), cabeceras, secciones, tablas, filtros y estados vacío/error/carga, sin cambios funcionales ni de contrato. Branch: `feat/admin-consistencia-visual`. Runner: `npm run test:admin-suite` + `test:acceso` + tests de UI existentes.

Paths: src/app/(admin)/admin/**, src/features/admin/components/**, src/features/admin/lib/admin-ui.ts, src/features/chat/components/admin-conversations-list.tsx, src/features/vemper/components/**

Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 291ae5bf
Aprobado por dev: 2026-12-18 sha256:6985a22042f5 (sellado por agente; dev dijo: "Implement the plan as specified")

## Specs

- **S1** — Pedido del plan F9 (textual): «Barrido de todas las pantallas de `src/app/(admin)/admin/**` para aplicar el mismo contenedor/ritmo visual (`ADMIN_PAGE_CLASS`, secciones, tablas, filtros, estados vacío/error/carga) y corregir desalineaciones como la de pedidos; respetar tokens y estados ya definidos (leer el valor actual antes de tocar cada clase).»
- **S2** — Pedido del plan F9 (textual): «Sin cambios funcionales ni de contrato; tests visuales/smoke existentes verdes.»

## Tasks

- [x] T1 — S1 — inline — done — Alinear contenedor/cabecera de páginas admin (pedidos, entregas manuales, conversaciones, home) a `ADMIN_PAGE_CLASS`, h1 estándar y skeletons de carga coherentes.
- [x] T2 — S1 — inline — done — Unificar secciones, tablas, filtros y avisos de error a los tokens/estados ya definidos (card `rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5`, tabla estándar y `ConfigAlert`).
- [x] T3 — S2 — inline — done — Verificación: typecheck, lint, arch, suites admin/acceso/chat/UI existentes y recibo SDD.

## Log

- L1 (2026-12-18): Plan autorizado «Implement the plan as specified» F9 (textual): «## F9 — Consistencia visual del admin (`admin-consistencia-visual`) - Barrido de todas las pantallas de `src/app/(admin)/admin/**` para aplicar el mismo contenedor/ritmo visual (`ADMIN_PAGE_CLASS`, secciones, tablas, filtros, estados vacío/error/carga) y corregir desalineaciones como la de pedidos; respetar tokens y estados ya definidos (leer el valor actual antes de tocar cada clase). - Sin cambios funcionales ni de contrato; tests visuales/smoke existentes verdes.»
- L2 (2026-12-18): Implementación T1–T2 (solo clases/estructura visual, sin tocar lógica ni contrato). **T1**: `/admin/pedidos` gana `<header>` con h1 «Pedidos» y su `OrdersFallback` deja de anidar `ADMIN_PAGE_CLASS` (ahora skeleton de sección como `EntregasFallback`); `/admin/entregas-manuales` envuelve en `<main className={ADMIN_PAGE_CLASS}>` con h1 y `AdminEntregasView` acepta `hideHeader` para no duplicar título; `/admin/conversaciones` usa `ADMIN_PAGE_CLASS` (página y fallback); `/admin/home` error con h1 + `ConfigAlert` y h1 del editor pasa de `text-xl sm:text-2xl` a `text-2xl sm:text-3xl`; `/admin/proveedores`, `/fallos`, `/[provider]` y su `error.tsx` usan `ConfigAlert`; `not-found` usa `ADMIN_SECONDARY_CTA_CLASS`. **T2**: `admin-conversations-list.tsx` usa `ADMIN_INPUT_CLASS`/`ADMIN_CTA_CLASS`/`ADMIN_SECONDARY_CTA_CLASS`, filtro con `shadow-elevate-sm`, error con tokens de `ConfigAlert` y vacío con `px-5 py-10 shadow-elevate-sm`; tablas admin (productos, clientes, categorías, páginas, historial de tema, catálogo/historial de proveedor, pedidos, reembolsos) alineadas al patrón ya definido en `DataTable`/`admin-config-ownership` (`rounded-xl bg-surface shadow-elevate-sm`, `thead border-b bg-bg/40`, filas `border-b border-surface/80 last:border-0`); vacíos de productos/clientes/categorías/páginas con el mismo patrón; filtros de reembolsos en card y `RefundSection` `space-y-4`; form «Nueva página» a card estándar; cards de pagos sin borde extra + alertas con tokens de `ConfigAlert` + header `space-y-1`.
- L3 (2026-12-18): Verificación T3. **Test-first**: cambio puramente visual de clases/estructura (sin comportamiento nuevo ni contrato), no hay RED ejecutable significativo; cobertura existente verde. `arch-guard` 0 errores (885 módulos); `npm run typecheck` ok; `npm run lint` 0 errores; `test:admin-suite` 311/311; `test:acceso` 136/136; `test:entrega` (entrega+chat) 93/93; `test:theme` 67/67; `test:vemper` 294/294. `Risk: none` (solo presentación; sin lógica, API, datos ni contrato). `📚 Referencias cargadas: verificacion/SKILL.md, constitution-fases.mdc, constitution-codigo.mdc, frontend-reference/SKILL.md, database/SKILL.md, test-infra/SKILL.md, git-espacio.mdc, odd-kit.mdc, engram.mdc`
- L4 (2026-12-18): Verificación y merge. Recibo SDD **27/27 verde** sobre árbol stageado `365bebfc24d3bd8e3a442df081c804c9ef4e763e` (head `4d1506e`), corrido con `env -u NODE_ENV NEXT_PUBLIC_APP_URL=https://playnexstore.com`. Commit de unidad `62b3b97`; merge `--no-ff` a `main` `a4439e8` con árbol idéntico al verificado. Rama `feat/admin-consistencia-visual` borrada tras el merge. Nota: `error.tsx` de proveedor conserva `<p role="alert">` con los tokens visuales de `ConfigAlert` porque el test estático `tests/observabilidad/error-boundaries.test.ts` exige el literal `role="alert"`. `📚 Referencias cargadas: verificacion/SKILL.md, constitution-fases.mdc, frontend-reference/SKILL.md`
=== RECIBO SDD ===
tree 365bebfc24d3bd8e3a442df081c804c9ef4e763e
head 4d1506e36413010df445bb58cbed56b80058fc97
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
