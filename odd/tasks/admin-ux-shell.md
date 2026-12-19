# admin-ux-shell — shell admin, dashboard con popover y acciones compactas en clientes

Objetivo: pulir la UX del panel admin: rango personalizado del dashboard en popover flotante, una sola marca "PlayNex Admin" con título de sección y menú de usuario en el topbar, y acciones de clientes en menú desbordante accesible. Branch: `feat/admin-ux-shell`. Runner: `npm run test:admin-suite`, `npm run test:paginas`, `npm run test:theme`.

Paths: src/features/admin/components/**, tests/admin/**
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-19 sha256:83229e175bb4 (sellado por agente; dev dijo: "Implement the plan as specified")

## Specs

- **S1** — Plan aprobado (Ola 1 / F2): en `admin-dashboard-view.tsx`, `WindowSelector` mantiene los segmentos 7/30/90 y reemplaza los inputs inline por un botón «Personalizado» que abre un popover flotante (`position: absolute`, sin empujar el header) con Desde/Hasta/Aplicar; cierre por Escape y click afuera; conserva `?from=&to=` y `data-testid="admin-dashboard-range"`.
- **S2** — Plan aprobado: en `admin-sidebar.tsx` dejar una sola marca «PlayNex Admin» (sin repetirla); en `admin-shell.tsx` mostrar en el topbar el título de la sección según la ruta derivado de `NAV_ITEMS` y menú de usuario (nombre/email + cerrar sesión), sin repetir «PlayNex Admin». Mantener `data-testid="admin-shell"`, `admin-topbar` y `admin-logout`; conservar accesibilidad (aria-expanded/controls, cierre por Escape/click afuera, logout con `logoutAction`).
- **S3** — Plan aprobado: no existe ítem «Entregas manuales» en el sidebar (verificado: no está en `NAV_ITEMS`; nada que quitar en esta superficie).
- **S4** — Plan aprobado: en `admin-customers-table.tsx` compactar acciones (suspender/reactivar, hacer/quitar revendedor) en un menú desbordante accesible por fila en vez de botones inline que estiran la tabla; conservar confirmaciones (delegadas a `AdminCustomersView`), estados deshabilitados/visibilidad (`canModerate`) y semántica de menú (`aria-haspopup`, `aria-expanded`, `role="menu"`, `role="menuitem"`, Escape y click afuera).
- **S5** — Riesgo: item 3 acotado (UI del shell y semántica de acciones; sin contratos de API/BD). Tests nuevos en `tests/admin/admin-ux-shell.test.ts` con render SSR y verificación de fuente para interacción no observable en HTML estático.

## Tasks

- [x] T1 — S1 — inline — pendiente — Popover de rango personalizado en dashboard + test.
- [x] T2 — S2–S3 — inline — pendiente — Sidebar marca única, topbar con título de sección y menú de usuario + tests.
- [x] T3 — S4 — inline — pendiente — Menú desbordante accesible en acciones de clientes + test.

## Log

- L1 (2026-12-18): Pedido aprobado por el dev: «ok esta todo claro haremos un plan veremo si podemos trabjar mas rapido en paralelo con agente y terminar rapdio lo que veas prudente para lanzarlo y avanzar rapdio correctamente eso si no se te olvide cumplir .cursor a loq ue correspon no te pido que se rompan las cosas si algun flujo eta comproveonn en lo que toque tomarlo enunc para que no se rompa cositas asi» y «Implement the plan as specified».

- L2 (2026-12-19): Implementación T1–T3 con TDD (`tests/admin/admin-ux-shell.test.ts`, RED→GREEN 5/5, render SSR + fuente). **T1**: `WindowSelector` extraído/exportado; segmentos 7/30/90 + botón «Personalizado» (`aria-haspopup="dialog"`, `aria-expanded`, `aria-pressed`), popover `absolute right-0 top-full` con `data-testid="admin-dashboard-range"`, Desde/Hasta/Aplicar, cierre por Escape (devuelve foco) y `pointerdown` fuera; conserva `?from=&to=`. **T2**: sidebar solo marca «PlayNex Admin» (sin nombre de usuario), exporta `sectionTitleForPath(pathname)` (match más específico de `NAV_ITEMS`, fallback «Admin»); topbar usa `usePathname` + `sectionTitleForPath`, menú de usuario con nombre/email y `Cerrar sesión` (`data-testid="admin-logout"`, `role="menu"`, Escape/click afuera, `logoutAction` intacto). **S3**: «Entregas manuales» ya no estaba en `NAV_ITEMS`, sin cambio. **T3**: `CustomerRowActions` en `admin-customers-table.tsx`: botón icono `AdminMoreIcon` con `aria-label="Acciones para <email>"`, `aria-haspopup="menu"`, `aria-expanded`, menú `role="menu"` posicionado fijo (flip arriba si no cabe), `role="menuitem"` para Suspender/Reactivar y Hacer/Quitar revendedor según rol/estado, foco al primer ítem, Escape devuelve foco y click afuera/scroll/resize cierran; confirmaciones siguen en `AdminCustomersView`. Añadido `AdminMoreIcon` a `admin-nav-icons.tsx` (ya existía `AdminChevronDownIcon`). Suites: `test:admin-suite` exit 0, `test:paginas` exit 0, `test:theme` exit 0; `typecheck` verde; `eslint` limpio. `Risk: item 3` acotado (UI admin: shell, navegación visible y acciones por fila; sin cambios de API/BD).
- L3 (2026-12-19): Verificación y merge. Recibo SDD **27/27 verde** sobre el árbol stageado `cf7ef9176af1` (head `d1e0612`) con `env -u NODE_ENV NEXT_PUBLIC_APP_URL=https://playnexstore.com npm run sdd:verify` (exit 0). Merge `--no-ff` a `main` con árbol idéntico al verificado, cubierto por el mismo recibo. Rama borrada.

=== RECIBO SDD ===
tree cf7ef9176af18c1e3512f80358b2dab3e317417a
head d1e06126cd0a846abca7580e04c9f73b2dfe0002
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
