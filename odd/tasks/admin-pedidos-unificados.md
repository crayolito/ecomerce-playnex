# admin-pedidos-unificados — una sola lista de pedidos con filtros de entrega y acciones directas

Objetivo: unificar `/admin/pedidos` y `/admin/entregas-manuales` en una única tabla de pedidos con filtros inteligentes (estado, entrega manual pendiente/fallida, búsqueda por cliente), mostrar el estado de entrega por pedido y permitir acciones directas sobre ítems pendientes/fallidos reutilizando `deliverManual` y la cola de entregas; `/admin/entregas-manuales` redirige a `/admin/pedidos` preservando filtros útiles. Branch: `feat/admin-pedidos-unificados`. Runner: `npm run test:admin-suite`, `npm run test:entrega`, `npm run test:unit`.

Paths: src/features/admin/components/admin-orders-table.tsx, src/features/admin/components/admin-entregas-view.tsx, src/features/admin/components/admin-order-drawer.tsx, src/features/admin/components/admin-config-ownership.tsx, src/features/admin/application/list-orders.ts, src/features/admin/actions/orders.ts, src/features/admin/data/orders.ts, src/features/admin/lib/**, src/features/entrega/data/admin-queue.ts, src/features/entrega/actions/**, src/app/(admin)/admin/pedidos/**, src/app/(admin)/admin/entregas-manuales/**, tests/admin/**, tests/entrega/**
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-19 sha256:3c6d02445195 (sellado por agente; dev dijo: "Implement the plan as specified")

## Specs

- **S1 — Una sola lista y redirección de ruta vieja.** Pedido del dev: «en pedidos por que hay todos lso pedio y entregan manual solo debe a ver una lsita con buenos finos nad amas mejor eso». Plan aprobado: «Unificar `/admin/pedidos` y `/admin/entregas-manuales` en una sola lista: `pedidos/page.tsx` muestra la tabla unificada con filtros inteligentes (estado, entrega manual pendiente/fallida, búsqueda) y acciones de entrega directa sobre ítems pendientes (reutilizando el flujo existente de `deliverManual` y la cola de `admin-queue.ts`). `/admin/entregas-manuales/page.tsx` redirige a `/admin/pedidos` preservando filtros útiles; verificar enlaces viejos.» Concretado: `/admin/pedidos` renderiza una única tabla (`AdminOrdersTable`) sin la sección/tabla separada de entregas; `/admin/entregas-manuales` redirige a `/admin/pedidos` preservando filtros válidos de la URL (`status`, `email`, `delivery`, `currency`, `buyerType`, `origin`, `provider`, `productId`, `needsAttention`) y agrega `delivery=manual_pending` si no viene uno; el enlace de `admin-config-ownership.tsx` apunta a `/admin/pedidos?delivery=manual_pending`.
- **S2 — Filtro de entrega en el listado de pedidos.** `listOrders` acepta `delivery` opcional con allowlist `manual_pending | failed` (cualquier otro valor → `VALIDATION_FAILED` 422): `manual_pending` incluye pedidos vivos (`status NOT IN ('cancelled','expired')`) con al menos un ítem `fulfillment_type='manual_chat'` en `awaiting_manual`; `failed` incluye pedidos vivos con al menos un ítem `fulfillment_status='failed'` (cualquier tipo). El filtro se combina con los existentes (estado, email, proveedor, producto, etc.), aplica igual a `total` y a la paginación keyset, y nunca duplica pedidos.
- **S3 — Cola de entrega visible por pedido y acciones directas.** Cada `OrderRowDTO` incluye `deliveryItems` con los ítems operativos del pedido (solo `awaiting_manual` o `failed` de pedidos vivos) con `id`, `productTitle`, `fulfillmentStatus`, `deliveryType` (`manual`|`automatico`), `canRetry` y `canRelease`; nunca expone `failure_reason`, contenido, payloads ni emails crudos extra. La tabla unificada muestra la columna Entrega con los ítems y acciones directas: en `awaiting_manual` manual ofrece «Entregar» y abre el drawer de credenciales existente (reutiliza `deliverManualItemAction`/`deliverManual`); en `failed` ofrece «Reintentar» y «Liberar stock» según `canRetry`/`canRelease` reutilizando las actions existentes; tras una acción exitosa recarga la lista con los filtros vigentes. Los pedidos sin ítems operativos muestran «—».
- **S4 — Filtros y búsqueda en la tabla unificada.** La tabla conserva los filtros existentes (estado, moneda, comprador, origen, proveedor, producto/variante, cliente email, solo con atención), agrega el select «Entrega» con «Todas», «Pendiente de entrega manual» (`manual_pending`) y «Entrega fallida» (`failed`), y mantiene la búsqueda por cliente email existente; los filtros iniciales útiles (`delivery`, `status`, `email`) se leen de la URL server-side y se pasan a la tabla como estado inicial. El detalle lateral (`AdminOrderDrawer`), el alta manual y la paginación keyset siguen funcionando sin cambios de contrato.
- **S5 — Pruebas y riesgo.** RED antes de implementar y GREEN después, sin relajar asserts existentes: tests PG nuevos para filtros `delivery` y `deliveryItems` (incluye exclusión de cancelados/expirados, flags de reintento/liberación, contenido no filtrado y total/paginación), tests unitarios/estáticos de helpers de redirect/parseo y de la UI unificada (sin tabla duplicada, filtro de entrega, acciones directas, ruta vieja redirige y enlace actualizado). `Risk: none` (solo listado admin/UI y query aditiva; no cambia authz, acciones de entrega, esquema, dinero ni contratos públicos; authz y mutaciones existentes se reutilizan sin modificar y hay tests que cubren la regresión).

## Tasks

- [x] T1 — S2, S3, S5 — inline — `delivery` en `orders.ts`/`list-orders.ts`/actions + `listAdminDeliveryItemsByOrderIds` en `admin-queue.ts`; tests PG 4/4 (RED→GREEN).
- [x] T2 — S1, S3, S4, S5 — inline — tabla unificada con filtro Entrega y `AdminDeliveryActions` (drawer reutilizado), `pedidos/page.tsx` con searchParams, redirect de `/admin/entregas-manuales`, enlace de config; tests UI/helpers 3/3 (RED→GREEN).
- [x] T3 — S5 — inline — commit `22e84dc` + merge `9e650cb` — Verificación focal + `sdd:verify` 27/27 en unidad y 27/27 en merge, doc cerrado y rama borrada.

## Log

- L1 (2026-12-18): Pedido aprobado por el dev: «ok esta todo claro haremos un plan veremo si podemos trabjar mas rapido en paralelo con agente y terminar rapdio lo que veas prudente para lanzarlo y avanzar rapdio correctamente eso si no se te olvide cumplir .cursor a loq ue correspon no te pido que se rompan las cosas si algun flijo eta comproveonn en lo que toque tomarlo enunc para que no se rompa cositas asi» y «Implement the plan as specified». Plan Ola 2 / F6 aprobado (ver S1–S5).

- L2 (2026-12-19): T1 y T2 implementados. Backend: `OrderListFilters.delivery` (`manual_pending` exige `manual_chat` en `awaiting_manual`; `failed` exige `failed` en cualquier tipo; ambos sobre pedidos vivos), `delivery` en `listOrders`/`listOrdersAction` con allowlist Zod 422; `listAdminDeliveryItemsByOrderIds` agrupa ítems operativos por pedido con flags allowlisted sin `failure_reason`; `OrderRowDTO.deliveryItems`. UI/rutas: `AdminOrdersTable` con filtro «Entrega», columna «Entrega» con ítems/acciones directas (`AdminDeliveryActions` extraído en `admin-entregas-view.tsx`, reutiliza `deliverManualItemAction`/retry/release y el drawer de credenciales), filtros iniciales desde URL; `/admin/pedidos` parsea `searchParams` server-side; `/admin/entregas-manuales` conserva authz/log y redirige con `buildLegacyEntregasRedirectUrl` (`delivery=manual_pending` por defecto); enlace de `admin-config-ownership.tsx` actualizado. RED observado antes de implementar (módulo helper ausente en UI y filtro `delivery` rechazado/`deliveryItems` undefined en PG). GREEN: `orders-delivery-filter-pg.test.ts` 4/4, `orders-unified-ui.test.ts` 3/3, regresión focal `orders-list`, `orders-list-filters`, `entrega/integration` 29/29; `typecheck` y `lint` (0 errores) verdes. `Risk: none` (listado admin/UI y query aditiva; authz, mutaciones y esquema reutilizados sin cambios).

- L3 (2026-12-19): Verificación SDD de la unidad: `env -u NODE_ENV -u CLOUDINARY_CLOUD_NAME NEXT_PUBLIC_APP_URL=https://playnexstore.com PLAYNEX_TEST_DB=playnex_f6_verify_test NODE_OPTIONS="--require /tmp/node-flush-exit.cjs" npm run sdd:verify` → exit 0, 27/27 gates, `sensible: true`, árbol `11dde158ae9be4e46fba2c0b771fe3b7998b76d4`. Commit de unidad `22e84dc` (T1–T2, 1453 líneas stageadas adiciones+deletas incluyendo tests; no se partió porque backend de filtros/DTO y su consumo en la tabla unificada son un único comportamiento cohesivo y comparten contrato/tests). Recibo:

=== RECIBO SDD ===
tree 11dde158ae9be4e46fba2c0b771fe3b7998b76d4
head 5d4e41dc3f1a78ae9e9997be7ad3d4f934f6b803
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

- L4 (2026-12-19): Merge a `main`: `git merge --no-ff --no-commit feat/admin-pedidos-unificados` limpio; verificación completa del árbol de merge con BD aislada fresca (`env -u NODE_ENV -u CLOUDINARY_CLOUD_NAME NEXT_PUBLIC_APP_URL=https://playnexstore.com PLAYNEX_TEST_DB=playnex_f6_merge_test NODE_OPTIONS="--require /tmp/node-flush-exit.cjs" npm run sdd:verify`) → exit 0, 27/27 gates, `sensible: true`, árbol `995b64e9c793d056a54ca0d86931b43b0adc6f5e`. Commit de merge `9e650cb`; rama `feat/admin-pedidos-unificados` borrada. Feature cerrada.

=== RECIBO SDD (merge) ===
tree 995b64e9c793d056a54ca0d86931b43b0adc6f5e
head 5d4e41dc3f1a78ae9e9997be7ad3d4f934f6b803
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
