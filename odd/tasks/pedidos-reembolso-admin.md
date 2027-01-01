# pedidos-reembolso-admin — botones «Reembolsar producto» y «Reembolsar pedido total» en el detalle (solo clientes registrados)

Objetivo: desde «Ver detalle» en `/admin/pedidos`, el admin puede reembolsar a la billetera un ítem puntual o todos los ítems no reembolsados de un pedido, únicamente cuando el comprador es un cliente registrado. Los invitados no tienen botón de reembolso (el reembolso se coordina por el medio original).

Paths: src/features/admin/application/refund-order-to-wallet.ts, src/features/admin/actions/refund-order-to-wallet.ts, src/features/admin/components/admin-orders-table.tsx, src/features/admin/components/admin-order-refund-modal.tsx, src/features/admin/components/admin-entregas-view.tsx, src/features/admin/lib/order-refund-eligibility.ts, tests/admin/refund-order-to-wallet.test.ts, tests/admin/order-refund-eligibility.test.ts, tests/admin/orders-unified-ui.test.ts, tests/admin/authz-matrix.test.ts, odd/tasks/pedidos-reembolso-admin.md
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2027-01-01 sha256:7df47310b38c (sellado por agente; dev dijo: "A solamente a los cleinte que estan regisator por que hay cleintes no estan registraod recuerda seos")

## Specs

- Pedido textual del dev: «aparte por que no ay bootn reembosolo pedio totaom o reembolsar por produco dentor fel pedido ?».
- Respuesta del dev a la opción de flujo (opción A, con corrección): «A solamente a los cleinte que estan regisator por que hay cleintes no estan registraod recuerda seos».
- **S1 — Botones en el modal «Ver detalle».** Solo para pedidos con comprador registrado (`buyerType !== "guest"`), en estado `paid`, `fulfilling` o `completed`, con un pago `confirmed`:
  - Cada ítem elegible muestra el botón «Reembolsar producto» (abre confirmación y reembolsa ese ítem a billetera). Si el ítem ya tiene la acción operativa existente «Reembolsar a billetera» (fallo de proveedor vivo, `operational.canWalletRefund`), no se duplica el botón genérico.
  - El pie del modal muestra «Reembolsar pedido total» cuando todos los ítems no reembolsados son elegibles y no tienen un reembolso activo; reembolsa todos los ítems no reembolsados del pedido en una sola operación.
  - Los pedidos de invitado muestran el aviso «Pedido de invitado: el reembolso se coordina por el medio original; no se acredita a billetera desde acá.» y ningún botón de reembolso.
  - Un ítem es elegible si está `delivered` o es `failed` de proveedor (`provider_code`/`provider_topup`), y no tiene reembolso `done`, `requested` ni `approved` (un `rejected` previo sí permite reintentar).
  - Estado del ítem: `refundStatus` `requested` se muestra «Reembolso solicitado» y `approved` «Reembolso aprobado» (además de los copys existentes).
- **S2 — Server Action de reembolso a billetera (`refundOrderToWalletAction`).** `refundOrderToWallet(deps, raw)` en `src/features/admin/application/refund-order-to-wallet.ts`:
  - Authz admin (sin sesión 401, no-admin 403), rate limit 60/h por admin (`admin:refund-order:<userId>`), input Zod estricto `{ orderId: uuid, orderItemId?: uuid }` (campos extra ⇒ 422 `VALIDATION_FAILED`), audit `audit_log.action = "order.refund_to_wallet"` en la misma TX (vía `runAdminMutation`).
  - TX atómica con locks en orden fijo `orders → order_items → refunds`. Exige pedido con `user_id IS NOT NULL` (invitado ⇒ `REFUND_ACTION_NOT_ALLOWED`), estado `paid|fulfilling|completed`, pago `confirmed`; ítem de otro pedido o inexistente ⇒ `REFUND_ITEM_NOT_IN_ORDER` (404).
  - Un ítem con reembolso `done` ⇒ `REFUND_ALREADY_DONE` (409); con reembolso activo `requested|approved` ⇒ `REFUND_ITEM_ALREADY_ACTIVE` (409); ítem no elegible (no `delivered` ni `failed` de proveedor) ⇒ `REFUND_ACTION_NOT_ALLOWED` (409). En «pedido total», si no queda ningún ítem pendiente ⇒ `REFUND_ALREADY_DONE`; si algún ítem no reembolsado es no elegible o tiene reembolso activo se rechaza completo sin escribir (`REFUND_ACTION_NOT_ALLOWED` / `REFUND_ITEM_ALREADY_ACTIVE`), sin reembolsos parciales silenciosos.
  - Monto y moneda los calcula el servidor con el prorrateo existente de Pagos (`completeItemRefundToWallet`/`loadRefundableLines`): nunca se recibe monto del cliente. Crea una fila `refunds` `done` con `destination='wallet'`, acredita `wallet_ledger` (`refund_credit`, `idempotency_key='refund:<refundId>'`) una sola vez y encola la notificación de reembolso existente (`refund:<id>:done`). No cambia `orders.status` ni `order_items.fulfillment_status` (AC-R-23).
  - Devuelve `{ orderId, refunds: [{ orderItemId, productTitle, refundId, amountBob, amountUsd }], totalAmountBob, totalAmountUsd }`.
- **S3 — Confirmación visual.** Modal `AdminOrderRefundModal` (nuevo, patrón de `AdminRefundFailedItemModal`): título y copy según sea producto o pedido total, avisa que se acredita a la billetera del cliente y que no se puede deshacer; botón confirmar deshabilitado mientras corre, error inline con `code · ref`, éxito con toast y refresco del detalle y la tabla.
- **S4 — Tests.** `tests/admin/order-refund-eligibility.test.ts` (unitario de elegibilidad UI/back). `tests/admin/refund-order-to-wallet.test.ts` (PG real): authz 401/403, input extra 422, ítem ajeno 404, invitado 409, pedido `completed` permitido, ítem `delivered` y fallo de proveedor permitidos, ítem pendiente rechazado, reembolso por ítem acredita ledger/monto prorrateado/audit, pedido total suma el pagado y crea una fila por ítem, doble llamada devuelve `REFUND_ALREADY_DONE` sin segundo crédito, concurrencia real acredita una vez, `orders.status` y `fulfillment_status` intactos. `tests/admin/orders-unified-ui.test.ts` verifica botones y aviso de invitado en el modal.
- Vuelta atrás: revertir los commits de la unidad; no hay migraciones nuevas (las filas `refunds` y `wallet_ledger` generadas corresponden a dinero ya acreditado y no se borran).
- Riesgo: alto (`Risk: item 1` — acredita dinero en billetera de forma irreversible, y `Risk: item 2` — mutación privilegiada admin sobre pagos). Requiere verificación independiente (skill `verificacion`).

## Tasks

- [x] T1 — S4 — escribir tests unitarios de elegibilidad y test PG de la action; observar RED.
- [x] T2 — S2 — implementar `refund-order-to-wallet.ts` y la action; observar GREEN en tests PG.
- [x] T3 — S1, S3 — helpers de elegibilidad, modal de confirmación, botones en «Ver detalle», labels de reembolso activo; tests UI en verde.
- [x] T4 — Verificación completa (`sdd:verify`) + verificador independiente; registrar recibo.

## Log

- **L1** — Pedido original (2026-12-31): «aparte por que no ay bootn reembosolo pedio totaom o reembolsar por produco dentor fel pedido ?» y respuesta del dev: «A solamente a los cleinte que estan regisator por que hay cleintes no estan registraod recuerda seos».
- **L2** — RED/GREEN: helper de elegibilidad y tests unitarios (`order-refund-eligibility.test.ts`, 4/4); action y tests PG reales (`refund-order-to-wallet.test.ts`, 6/6 con `pg-test-preflight --require`: authz 401/403, input extra 422, ítem ajeno 404, invitado/pedido no pagado/ítem no elegible 409 sin escrituras, ítem `delivered` y fallo de proveedor, pedido total con salto de `done`, doble llamada `REFUND_ALREADY_DONE` y concurrencia real con un solo crédito). Tests focales de UI/labels/authz en verde (19 + authz-matrix) y `npm run typecheck` exit 0. El primer `sdd:verify` falló por `.env.local` con `NEXT_PUBLIC_APP_URL=http://localhost:3000` en `next build`; los siguientes corrieron con `NEXT_PUBLIC_APP_URL=https://playnexstore.com`. Dos corridas intermedias tuvieron fallas flakies ajenas al diff (`email-templates-data.test.ts` y `delivery-mode.test.ts`, ambas pasaron solas y en la corrida final).
- **L3** — Verificación independiente (subagente solo lectura): S1-S4 ✅, sin blockers. `sdd:verify` final en verde con el override de `NEXT_PUBLIC_APP_URL`; commit de unidad `feat(admin): reembolsar producto o pedido total a billetera desde Ver detalle`.

=== RECIBO SDD ===
tree b0ed336c063d4c0b9749426c0bd2012a36afbd71
head 9ac2c2483037aa845fd31ec200cbb2942f5abc53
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
escrito /root/proyectos/ecommerce/.sdd/receipt.json
==================
