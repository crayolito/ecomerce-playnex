# pagos-confirmacion-qr — pagos unificados: mover confirmación QR a configuración de pagos

Objetivo: mover el panel «Pagos por confirmar» (`AdminPendingQrPanel`) de `/admin/pedidos` a la sección de pagos (`/admin/configuracion/pagos`), conservando `data-testid="admin-pending-qr"` y el flujo `confirmQrBobPaymentAction` sin cambios. Branch: `feat/pagos-confirmacion-qr`. Runner: `npm run test:admin-suite` + `test:pagos` + `test:entrega`.

Paths: src/app/(admin)/admin/pedidos/page.tsx, src/app/(admin)/admin/configuracion/pagos/page.tsx, src/features/admin/components/admin-payment-config-view.tsx, src/features/admin/components/admin-pending-qr-panel.tsx, tests/admin/**

Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 291ae5bf
Aprobado por dev: 2026-12-18 sha256:4036702e2521 (sellado por agente; dev dijo: "Implement the plan as specified")

## Specs

- **S1** — Mover `AdminPendingQrPanel` de `/admin/pedidos` (`src/app/(admin)/admin/pedidos/page.tsx`) a la sección de pagos (`src/app/(admin)/admin/configuracion/pagos/page.tsx` / `admin-payment-config-view.tsx`), conservando `data-testid="admin-pending-qr"` y el flujo `confirmQrBobPaymentAction` sin cambios.
- **S2** — Dejar la carga de pendientes en Suspense igual que hoy; quitar el panel y su carga de `pedidos/page.tsx`.
- **S3** — Actualizar tests que esperan el panel en pedidos (buscar `admin-pending-qr` en `tests/`), sin eliminar cobertura de confirmación QR. Agregar cobertura de que el panel se renderiza en `/admin/configuracion/pagos` y ya no en `/admin/pedidos`.

## Tasks

- [x] T1 — S1–S3 — inline — done — Mover panel QR a pagos + ajustar página de pedidos + tests.

## Log

- L1 (2026-12-17): Plan autorizado «Implement the plan as specified» F5.
- L2 (2026-12-18): Implementación S1–S3. `src/app/(admin)/admin/configuracion/pagos/page.tsx` carga `listPendingQrPayments(adminDeps())` en `<Suspense>` y la pasa como `pendingQr` a `AdminPaymentConfigView` (prop opcional `ReactNode`), que la renderiza dentro del `<main>` tras el header. `src/app/(admin)/admin/pedidos/page.tsx` ya no importa ni carga el panel (`PendingQrData`/`PendingQrFallback`/`PendingQrLoadError` eliminados); se conserva `data-testid="admin-pending-qr"` y `confirmQrBobPaymentAction` en `admin-pending-qr-panel.tsx` sin cambios de flujo (solo se actualizó su comentario de ubicación). Tests: nuevo `tests/admin/pending-qr-placement.test.ts` (3/3) que verifica placement en pagos, ausencia en pedidos y conservación del testid/flujo; RED observado contra la base (stash de fuentes → falla `doesNotMatch` de pedidos y asserts de pagos ausentes), GREEN tras el cambio. Suites: `npm run test:admin-suite` 311/311; `npm run test:pagos` 196/196; `npm run test:entrega` 93/93. `Risk: none` (reubicación de UI; authz de página y acciones de pago sin cambios).
- L3 (2026-12-18): Verificación (skill `verificacion`, zona sensible pagos/admin → gatesSensibles):
  - Recibo SDD **26/26 verde** sobre el árbol stageado `5f59323e3db56842aa8d49740ed32214dccd8297` (head `4a577b0`), con `env -u NODE_ENV NEXT_PUBLIC_APP_URL=https://playnexstore.com npm run sdd:verify` (exit 0; `.env.local` con localhost no se tocó). Incluye `test:admin` 311/311, `test:pagos` 196/196, `test:entrega` 93/93, `build`, `migrations`, `typecheck`, `lint`, `arch` y resto de suites.
  - RED/GREEN del test nuevo `tests/admin/pending-qr-placement.test.ts`: RED contra la base (stash de las 4 fuentes; falla el `doesNotMatch` de pedidos), GREEN 3/3 tras el cambio.
  - Conformidad visual (modo conformidad): no se agregó ningún estilo ni token nuevo; el panel conserva sus clases y se reutiliza tal cual; `pendingQr` se renderiza dentro del `<main>` existente (`ADMIN_PAGE_CLASS`).
  - Seguridad: authz de página sin cambios (`getSession` → `/login`, rol no-admin → `/`); `confirmQrBobPaymentAction`/`listPendingQrPaymentsAction` intactas; sin HTML crudo; errores con código + correlación.
  - `📚 Referencias cargadas: verificacion/SKILL.md, constitution-fases.mdc, constitution-codigo.mdc, database/SKILL.md, git-espacio.mdc, odd-kit.mdc, engram.mdc`
- L4 (2026-12-18): Merge `--no-ff` a `main` (`0085f97` → merge commit `cd18aa3`); árbol del merge `5f59323e` idéntico al verificado y head previo `4a577b0` (mismo recibo 26/26 cubre el merge). Rama `feat/pagos-confirmacion-qr` borrada tras el merge.

=== RECIBO SDD ===
tree 5f59323e3db56842aa8d49740ed32214dccd8297
head 4a577b0978d4ab54414276afc86f36c7ce60620c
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
