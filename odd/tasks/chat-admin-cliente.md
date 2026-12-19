# chat-admin-cliente — chat real admin↔cliente con entrega reflejada, cursor y autorización por objeto

Objetivo: convertir las solicitudes de soporte en un chat real entre admin y cliente usando `messages` (texto plano 1..4000, allowlist de DTO), con autorización por objeto (dueño del pedido/conversación o admin), rate limit de envío, auditoría de acciones admin, inicio de conversación desde el pedido, mensajes paginados por cursor `(created_at, id)` sin OFFSET, carga inicial server-side y polling liviano pausado/backoff; la entrega manual publica su contenido como mensaje del chat y sigue visible en "Tu entrega". Branch: `feat/chat-admin-cliente`. Runner: `npm run test:entrega`, `npm run test:cuenta`, `npm run test:admin-suite`, `npm run typecheck`, `npm run lint`.

Paths: src/features/chat/**, src/app/(admin)/admin/conversaciones/**, src/app/api/chat/**, src/app/(cuenta)/cuenta/soporte-garantias/**, src/app/(shop)/pedido/[token]/page.tsx, src/features/cuenta/components/support/**, src/features/entrega/application/deliver-manual.ts, src/features/admin/components/admin-order-drawer.tsx, src/features/admin/actions/orders.ts, tests/chat/**, tests/entrega/**, tests/cuenta/**
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-19 sha256:7cb10dd19176 (sellado por agente; dev dijo: "Implement the plan as specified")

## Specs

- **S1 — Chat real con `messages`, autorización por objeto y validación.** Pedido del dev: «claro se habre un chat en pediso esa coroin el enviar a ese chat lelgar con clarida que lo vera», «al entegar en el chat nove el va poner entreta le debe salir lo que el agare por que lo que el hara es una enterga maunal pero depend del tipo de producot entein sobre el chat se va reglejar eso», «3. si cera un admin al cleinte el clein lo vera en su apartado el admini vera eso mismo por ese medio va cooridn al enter y despcaha rel produco». Plan aprobado: «Crear el chat real admin↔cliente: conversaciones con `messages` (tabla ya existe en schema.sql con `sender_type`, `kind='text'`, límite 1..4000 e índice `(conversation_id, created_at)`). Definir autorización por objeto: solo el cliente dueño de la conversación/pedido y admins pueden leer/escribir; validar en servidor (no confiar en IDs del cliente), rate limit de envío, sanitización/escape y audit de acciones admin.» Concretado: capa `chat` de mensajes (`sendMessage`, `listMessages`) con DTO allowlist (`id`, `senderType`, `body`, `createdAt`, `readAt`) sin `sender_user_id`, tokens ni emails; cuerpo texto plano 1..4000 con NFC/trim, sin controles salvo salto de línea y sin `<`/`>`; el render React escapa el texto (nunca `dangerouslySetInnerHTML`). Autorización: sesión dueña (`userId`), admin (cualquier conversación) o invitado con token de conversación o token de pedido dueño del pedido (hash); ajeno ⇒ `CHAT_NOT_PARTICIPANT` sin filtrar existencia; conversación cerrada ⇒ `CHAT_CONVERSATION_CLOSED` (409) y queda solo lectura; rate limit de envío (30/min por actor+conversación) ⇒ `CHAT_RATE_LIMITED` (429). Las acciones admin (iniciar conversación, enviar mensaje) escriben `audit_log` sin contenido del mensaje. Los endpoints `/api/chat/conversations/[id]/messages` (`GET` paginado, `POST` envío) y `/api/chat/conversations/admin` (inicio admin desde un pedido) validan en frontera con Zod y responden RFC 9457.
- **S2 — Admin inicia conversación desde el pedido y responde en `/admin/conversaciones`.** Plan aprobado: «Admin: crear/iniciar conversación desde el pedido/cliente y verla/responder en `/admin/conversaciones`; conservar cierre de solicitudes y listado paginado». Concretado: `startAdminConversation` (solo admin, rate limit, valida pedido, reutiliza conversación abierta del pedido si existe o crea `order_issue` con el dueño/invitado del pedido) y primera nota admin como mensaje; en `AdminOrderDrawer` se muestra enlace «Ver conversación» si hay `conversationId` o formulario «Iniciar chat» si no. La bandeja `/admin/conversaciones` conserva filtros/total/paginación offset y cierre, y cada ítem enlaza a `/admin/conversaciones/[id]` donde se carga el hilo server-side y se puede responder; cerrada queda solo lectura. El admin puede iniciar/respnder en `/admin/conversaciones` también.
- **S3 — Cliente ve el hilo en su cuenta/pedido y responde.** Plan aprobado: «Cliente: ver el hilo en su cuenta/pedido (apartado correspondiente) y responder.» Concretado: `/cuenta/soporte-garantias` enlaza cada solicitud a `/cuenta/soporte-garantias/[id]` con hilo server-side inicial y composer (sesión dueña); `/pedido/[token]` muestra el hilo de las solicitudes del invitado en el mismo apartado de soporte, con composer usando `x-order-token` leído de `useParams()` (nunca se pinta el token en el DOM ni viaja en props) y sin `localStorage`; el usuario registrado dueño accede desde cuenta y el pedido muestra el enlace a cuenta. Un invitado solo ve hilos de SU pedido; un token ajeno/inválido ⇒ 403.
- **S4 — Entrega manual reflejada en el chat y en "Tu entrega".** Plan aprobado: «Entrega manual: al entregar desde el admin, publicar el contenido entregado como mensaje en la conversación y mantenerlo visible en "Tu entrega" del pedido; la fuente de verdad del contenido sigue siendo la entrega del pedido.» Concretado: `deliverManual` inserta un mensaje `sender_type='system'` en la conversación `manual_request` del ítem (reutiliza la abierta o crea una con dueño/invitado del pedido si no existe) con los campos entregados formateados `Etiqueta: valor`, truncado al límite de 4000, antes de `closeOnResolve`; el contenido sigue viniendo de `deliveries` en `OrderDeliverySection` («Tu entrega»). Nunca se publica `failure_reason` ni se loguea contenido; el auditar no cambia.
- **S5 — Cursor `(created_at, id)` sin OFFSET, carga inicial server-side y polling liviano.** Plan aprobado: «Performance: paginación por cursor `(created_at, id)` (sin OFFSET), carga inicial server-side y actualización liviana con polling pausado cuando la pestaña está oculta o backoff, sin bloquear la UI; no introducir bucles agresivos. Si se requiere migración de índice, coordinar: en esta ola la migración es de F4, así que usar el índice existente o dejar la mejora para F8/F5.» Concretado: lectura keyset por `(created_at DESC, id DESC)` para página inicial/antes y `(created_at ASC, id ASC)` para `after` (nuevos), cursor opaco `createdAt|id` validado; sin `OFFSET`; índice existente `ix_messages_conversation(conversation_id, created_at)` usado. UI (`ChatThread`) recibe mensajes iniciales del RSC, carga anteiores con «Cargar anteriores», y hace polling incremental cada 5 s con `after`, pausado cuando `document.hidden` y con backoff exponencial (hasta 60 s) ante errores/`429`, sin bloquear la UI; nunca crea un bucle agresivo. Páginas de detalle server-side: `/admin/conversaciones/[id]`, `/cuenta/soporte-garantias/[id]`; `/pedido/[token]` carga hilos iniciales de sus solicitudes.
- **S6 — Pruebas, regresión y riesgo.** RED antes de implementar y GREEN después, sin relajar asserts existentes: tests PG de envío/lectura, autorización por objeto (dueño, invitado con token de pedido y conversación, ajenos, admin), cerrada, rate limit, sanitización/escape, auditoría admin sin contenido, paginación por cursor sin OFFSET (incluye empate created_at), inicio admin desde pedido, publicación de entrega manual como mensaje y conservación de "Tu entrega"; tests unitarios/estáticos de UI y polling. `Risk: item 1 + item 3` (cambia el esquema de mensajes persistidos en la BD —sin migración, tabla existente— y añade superficie API/contrato de chat y un efecto en `deliverManual`; authz y validaciones cubiertas por tests). Verificación independiente al cerrar.

## Tasks

- [x] T1 — S1, S4, S5 — inline — chat messages (domain/data/application: send/list/start admin), hook en `deliverManual`, endpoints API, tests PG+unit RED→GREEN. Evidencia: `tests/chat/messages.integration.test.ts` + `tests/chat/domain.test.ts` (7 PASS en `playnex_s1_test`).
- [x] T2 — S2, S3, S5, S6 — inline — `ChatThread` con polling/backoff/visibilidad, páginas admin detalle + inbox links + drawer iniciar chat, cuenta detalle + soporte, pedido invitado hilo, tests UI/estáticos RED→GREEN. Evidencia: `tests/chat/chat-ui.test.ts` (5 PASS); `npm run typecheck` PASS; `npm run test:entrega` 107 PASS; `npm run test:cuenta` 92 PASS; `npm run test:admin-suite` 344 PASS; eslint focal PASS.
- [x] T3 — S6 — inline — commit `7087f6d` + merge `f885b60` — verificación focal + `sdd:verify` 27/27 en unidad y 27/27 en merge, doc cerrado.

## Log

- L1 (2026-12-18): Pedido aprobado por el dev: «ok esta todo claro haremos un plan veremo si podemos trabjar mas rapido en paralelo con agente y terminar rapdio lo que veas prudente para lanzarlo y avanzar rapdio correctamente eso si no se te olvide cumplir .cursor a loq ue correspon no te pido que se rompan las cosas si algun flijo eta comproveonn en lo que toque tomarlo enunc para que no se rompa cositas asi» y «Implement the plan as specified». Ola 2 / F7 aprobado (ver S1–S6).
- L2 (2026-12-19): T1 completado: dominio de mensaje (NFC, 1..4000, sin HTML/controles), cursor `createdAt|id`, keyset sin OFFSET, autorización por objeto (dueño/admin/invitado por token de conversación o pedido), cerrada solo lectura, rate limit, audit admin sin contenido, hook `publishManualDeliveryMessage` antes de `closeOnResolve`; tests PG 7/7 PASS.
- L3 (2026-12-19): T2 completado: `ChatThread` con inicial server-side, «Cargar anteriores», polling `setTimeout` 5s con `document.hidden` y backoff hasta 60s; páginas `/admin/conversaciones/[id]` y `/cuenta/soporte-garantias/[id]`; enlaces desde bandeja y soporte; `AdminOrderDrawer` con «Ver conversación» / «Iniciar chat»; `/pedido/[token]` con `GuestChatThreads`. Evidencia: `test:entrega` 107 PASS, `test:cuenta` 92 PASS, `test:admin-suite` 344 PASS, `typecheck` PASS, eslint focal PASS.


- L4 (2026-12-19): Verificación SDD de la unidad: `env -u NODE_ENV NEXT_PUBLIC_APP_URL=https://playnexstore.com node .cursor/scripts/sdd/wt.mjs exec -- npm run sdd:verify` → exit 0, 27/27 gates, `sensible: true`, árbol `19cc4f1c32f61e0e7caca39f06010fce1b80e933`, commit de unidad `7087f6d` (2280 líneas stageadas; la unidad es un único comportamiento cohesivo backend+UI+tests PG del chat real; guía de 400 es advisory y no se partió para no fragmentar contrato y pruebas). El primer intento con `NODE_ENV=development` falló solo en `build` por `/_global-error`; se repitió con `NODE_ENV` sin setear y pasó 27/27. Recibo:

=== RECIBO SDD ===
tree 19cc4f1c32f61e0e7caca39f06010fce1b80e933
head 161904153e466b676b935b8045aedd1aac72397a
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


- L5 (2026-12-19): Merge a `main`: `git fetch` + `git pull --ff-only` (main al día), `git merge --no-ff --no-commit feat/chat-admin-cliente` limpio; verificación completa del árbol de merge con BD fresca aislada `PLAYNEX_TEST_DB=playnex_f7_merge_test` (`env -u NODE_ENV NEXT_PUBLIC_APP_URL=https://playnexstore.com PLAYNEX_TEST_DB=playnex_f7_merge_test NODE_OPTIONS="--require /tmp/node-flush-exit.cjs" npm run sdd:verify`) → exit 0, 27/27 gates, `sensible: true`, árbol `66c8a7cd4ff10821c90de97d8b1dd2ad475d2441`. Commit de merge `f885b60`. Recibo:

=== RECIBO SDD ===
tree 66c8a7cd4ff10821c90de97d8b1dd2ad475d2441
head 161904153e466b676b935b8045aedd1aac72397a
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
