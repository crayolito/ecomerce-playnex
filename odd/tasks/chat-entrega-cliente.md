# chat-entrega-cliente — chat de entrega/soporte desde la orden del cliente registrado

Objetivo: cerrar el punto 8 pendiente del backlog dic-2026: el cliente registrado abre el chat temporal de su pedido desde `/cuenta/ordenes` (entrega manual por ítem o consulta del pedido), el admin llega a la entrega desde la conversación y la entrega publicada sigue cerrando el hilo y completando el pedido. Branch: `feat/ajustes-dic20`. Delivery: `ask-on-risk`. Runner: `npm run test:cuenta`, `npm run test:entrega`, `npm run typecheck`, `npm run lint`.

Paths: src/features/cuenta/**, src/app/(cuenta)/cuenta/ordenes/**, src/app/(admin)/admin/conversaciones/**, tests/cuenta/**, tests/chat/**, odd/tasks/chat-entrega-cliente.md
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-20 sha256:768069e545f7 (sellado por agente; dev dijo: "ontinuarn pues gooo con todos lo puntos si neceis subagente sin perjuicar apra avanzar dale")

## Specs

- **S1 — Cliente registrado abre el chat temporal desde `/cuenta/ordenes`.** Pedido literal: «puede abrir un chat de soprote hablar con el admin un chat temporal en ordens» y «cuando es algo manual hproudoc freado por el adminintrador que pasa el admininitrao puede enviar por el mismo chat entergar y se complet al entergar» (dev aprobó la tabla de puntos y luego pidió «continuar pues gooo con todos los puntos si necesitas subagente sin perjudicar para avanzar dale»). Para cada ítem de la orden con `fulfillmentStatus === "awaiting_manual"` (producto manual esperando entrega), la tarjeta de la orden muestra un botón cliente `Abrir chat de entrega` (`data-testid="cuenta-chat-manual-<itemId>"`) que hace `POST /api/chat/conversations` con `{ topic: "manual_request", orderItemId }` y navega a `/cuenta/soporte-garantias/<id>`. Para órdenes pagadas/en preparación/completadas sin ítems en `awaiting_manual` se muestra un botón `Abrir chat de soporte` (`data-testid="cuenta-chat-pedido-<orderId>"`) que hace `POST /api/chat/conversations` con `{ topic: "order_issue", orderId }` y navega al mismo detalle. La creación reutiliza el hilo abierto existente (idempotente en el backend) y muestra un mensaje de error legible si falla; el botón se deshabilita mientras está pendiente (sin doble envío). No se cambia el contrato del endpoint ni se agrega una ruta API nueva. Las acciones existentes de la orden se conservan.
- **S2 — Admin llega a la entrega manual desde la conversación.** Pedido literal: «el admin puede enviar por el mismo chat entregar». En `/admin/conversaciones/[id]` se muestra un enlace visible `Ir a la entrega` (`data-testid="admin-conversacion-entrega"`) hacia `/admin/pedidos?delivery=manual_pending` (cola unificada real de entregas manuales) cuando la conversación es de tema `manual_request` o tiene `orderCode`. Al entregar desde la cola, el comportamiento existente sigue publicando el mensaje de entrega en el hilo y cerrando la solicitud (`deliverManual` / `deliverManualPool` + `closeOnResolve`), sin duplicar lógica.
- **S3 — Pruebas y riesgo.** Tests estáticos/UI que cubren el botón de chat en `/cuenta/ordenes`, el enlace admin en el detalle de conversación y el test PG de `createRequest` con sesión registrada para `manual_request` (crear, reutilizar hilo abierto y rechazar pedido/ítem ajeno) en `tests/chat/integration.test.ts`. `Risk: item 2` (superficie de sesión/autorización; la autorización real sigue en el servidor y se mantiene cubierta por tests). `Risk: item 3` por tocar la UI de `/cuenta/ordenes` y el detalle admin sin cambiar contratos.

## Tasks

- [x] T1 — S1, S2, S3 — delegado (writer) — botón de chat cliente, enlace admin a entrega, tests UI/PG. Evidencia: `order-chat-button.tsx`, `ordenes/page.tsx`, `admin/conversaciones/[id]/page.tsx`, `tests/cuenta/account-ui.test.ts`, `tests/chat/integration.test.ts`; `test:cuenta` 105/105, `test:entrega` 117/117, `test:admin-suite` 401/401.

## Log

- L1 (2026-12-20): Pedido original del dev sobre el punto 8 (chat temporal en órdenes para producto manual, admin entrega y se completa) y confirmación de la tabla de puntos; la parte de backend de chat/entrega ya existe (feature `chat-admin-cliente` cerrada). Falta el acceso del cliente registrado desde su orden y el enlace admin a la cola de entrega. Aprobado con «continuar pues gooo con todos los puntos si necesitas subagente sin perjudicar para avanzar dale».

=== RECIBO SDD ===
tree 36d24e623c7d43b821087fd9acf7264270aefafd
head 99b69a5b1fab09da3cdc4bef8b2895fdeb5ddd13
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
- LL2 (2026-12-20): Merge a `main` (`f4236d7`, verificado 26/26 con BD aislada `playnex_merge_test`), cierre de docs `f89920f`, push a `origin/main` y deploy a producción (Dokploy `J-vbwTCjevrjTwrTD7Es` → `done`, `errorMessage: null`, commit `f89920f`). Smoke: `/` 200, `/login` 200, `/cuenta` 200, `/admin` 404 sin cookie. Rama `feat/ajustes-dic20` borrada.
