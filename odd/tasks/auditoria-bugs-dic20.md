# auditoria-bugs-dic20 — corrección de los bugs claros de la auditoría web (punto 3)

Objetivo: corregir los bugs claros detectados al auditar toda la web el 2026-12-20: pago tardío `late_confirmed` (500), descuento reseller ausente en el quote, pedidos manuales sin validación de `input_data` ni expiración, stock de `manual_topup` no descontado, entregas manuales fuera de «Entregas digitales», totales USD mostrados como BOB, CSV de cuentas sin quoting y modal de importación del inventario sin tipo de entrega. Branch: `feat/ajustes-dic20`. Delivery: `ask-on-risk`. Runner: `npm run test:checkout`, `npm run test:storefront`, `npm run test:admin-suite`, `npm run test:cuenta`, `npm run typecheck`, `npm run lint`.

Paths: src/features/checkout/**, src/features/admin/**, src/features/order-confirmation/**, src/lib/account/queries/account-giftcards.ts, src/app/(cuenta)/cuenta/ordenes/**, src/app/(shop)/checkout/pago/**, tests/checkout/**, tests/admin/**, tests/cuenta/**, tests/storefront/**, odd/tasks/auditoria-bugs-dic20.md
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-20 sha256:9117d6b842bf (sellado por agente; dev dijo: "ontinuarn pues gooo con todos lo puntos si neceis subagente sin perjuicar apra avanzar dale")

## Specs

- **S1 — Pago `late_confirmed` legible (sin 500).** Pedido literal: «3. un Bug cuando bug hay acaos ? es mi duda en toda la web auditala y me avisas»; el dev confirmó los arreglos con «3 si». `PaymentStatus` y `PAYMENT_STATUSES` incluyen `"late_confirmed"` (valor real del CHECK de `payments`), por lo que leer el último pago en `/pedido/[token]` y `/checkout/pago/[token]/qr` ya no lanza `INTERNAL_ERROR`; `PAYMENT_STATUS_LABELS` muestra `confirmado tardío` y la vista QR lo trata como estado cerrado (no espera pago ni reintenta). Cualquier otro estado desconocido sigue siendo corrupción (`INTERNAL_ERROR`).
- **S2 — Quote aplica el descuento de revendedor igual que `createOrder`.** Pedido literal: «3 si» (confirmación del punto 3 de la auditoría). `quoteOrder` usa el mismo descuento `store_settings.reseller_discount_pct` y `applyDiscountPct` que `createOrder` cuando la sesión es `reseller`; el `unitPrice`/`lineTotal`/`subtotal`/`total` cotizado coincide con el pedido creado. Una sesión cliente/invitado o un porcentaje `0` no cambia el quote actual. Si falta la fila de `store_settings` con sesión reseller, se comporta fail-closed como `createOrder` (`CONFIG_MISSING`).
- **S3 — Alta manual valida `input_data` contra `input_schema`.** Pedido literal: «3 si» (confirmación del punto 3 de la auditoría). `loadManualOrderVariant` trae `input_schema` y `manual_fulfillment_type` del producto; `createManualOrder` valida cada línea con `validateCheckoutInputData` (con `allowNumber` solo para `manual_topup`) y persiste el `input_data` normalizado. Un campo requerido faltante, tipo inválido o clave desconocida rechaza con `INPUT_DATA_INVALID` (422) sin crear pedido. Las variantes sin esquema siguen creando con `{}`. Limitación declarada: el modal admin todavía no renderiza campos dinámicos; la validación del servidor rechaza el alta de variantes que exijan datos (no se guarda un pedido incompleto).
- **S4 — Alta manual en `pending_payment` encola `order.expire`.** Pedido literal: «3 si» (confirmación del punto 3 de la auditoría). `createManualOrder` con `status` `pending_payment` inserta en la misma transacción el job `checkout/order.expire` con `payload { orderId }`, `run_at = expires_at` y `dedup_key = order.expire:<orderId>` (mismo formato que `createOrder`, usando un helper compartido). Un alta `paid` no encola expiración. El sweep de expiración expira el pedido y libera su stock reservado.
- **S5 — Stock de `manual_topup` (`manual_chat`) se descuenta y se restaura.** Pedido literal: «3 si» (confirmación del punto 3 de la auditoría). Al crear un pedido (`createOrder` y `createManualOrder`, pagado o pendiente) cada ítem de variante `fulfillment_type = 'manual_chat'` con `stock_quantity IS NOT NULL` descuenta atómicamente `quantity` con lock de la fila; stock insuficiente ⇒ `INSUFFICIENT_STOCK` y rollback completo (sin pedido, ítems, reservas ni jobs). `stock_quantity IS NULL` sigue siendo ilimitado. `releaseStockForOrder` restaura el stock de esos ítems cuando el pedido pasa a `expired`/`cancelled` (expiración y rechazo antifraude), sumando por variante las cantidades de los ítems; un pedido pagado no restaura. Las variantes `own_stock` mantienen su reserva por `stock_units` sin cambios.
- **S6 — Entregas manuales aparecen en «Entregas digitales».**  Pedido literal: «3 si» (confirmación del punto 3 de la auditoría). `loadAccountGiftcards` incluye `fulfillment_type = 'manual_chat'` (además de `own_stock`, `provider_code`, `provider_topup`) porque una entrega manual `delivered` con `content_enc` ya habilita «Ver contenido» en `/cuenta/ordenes` y se revela por `POST /api/account/deliveries/:id/content`. Se ajusta el test `tests/cuenta/giftcards.integration.test.ts` (antes esperaba excluir `manual_chat`) para afirmar que la entrega manual entregada aparece y sigue excluyendo entregas no `delivered` y pedidos ajenos; el DTO conserva su allowlist sin contenido.
- **S7 — Totales de `/cuenta/ordenes` respetan la moneda del pedido.** Pedido literal: «3 si» (confirmación del punto 3 de la auditoría). La tarjeta de orden formatea `order.total` con `formatMoney` según `order.currency` (`USD`/`BOB` con fallback BOB) en vez de forzar BOB; la billetera mantiene `formatBobAmount`.
- **S8 — Importación de cuentas con quoting RFC 4180.** Pedido literal: «3 si» (confirmación del punto 3 de la auditoría). `serializeAccountPoolRows` entrecomilla cada campo cuando contiene coma, comilla doble, CR o LF y duplica las comillas internas, de modo que contraseñas con `,` o `"` sobreviven al parser CSV del importador; el texto sin caracteres especiales conserva el formato actual (`Correo,Contraseña\na@example.test,clave`). Se agrega caso con coma y comilla al test de `serializeAccountPoolRows`.
- **S9 — Importación desde `/admin/inventario` reconoce el tipo de entrega.** Pedido literal: «3 si» (confirmación del punto 3 de la auditoría). `InventoryVariantOptionDTO` y `readInventoryVariantOptions` incluyen `manualFulfillmentType` (`account_pool | code_pool | manual_topup | null` desde `products.manual_fulfillment_type`); `AdminImportModal` elige el modo cuenta/código/genérico según el tipo de la variante seleccionada (con fallback a la prop `manualFulfillmentType` para el drawer de producto). Se ajusta el assert de claves del DTO en `tests/admin/stock-inventory.test.ts` (ahora incluye `manualFulfillmentType`, cambio declarado en esta spec) y se cubre que una variante `account_pool` viaje con su tipo.
- **S10 — Pruebas, regresión y riesgo.** Tests RED→GREEN por spec en `tests/checkout/`, `tests/storefront/quote-order.test.ts`, `tests/admin/manual-order.test.ts`, `tests/admin/stock-inventory.test.ts`, `tests/admin/product-drawer-editor-ui.test.ts`, `tests/cuenta/`; sin relajar otros asserts fuera de los declarados en S6 y S9. `Risk: item 1` (baja de `stock_quantity` persistido y flujos de expiración/cancelación), `Risk: item 2` (pago tardío y validación en el borde de pedidos), `Risk: item 3` (contrato `PaymentStatus`, DTO de opciones de inventario y comportamiento compartido de creación de pedidos). Verificación independiente al cerrar.

## Tasks

- [x] T1 — S1, S2, S3, S4, S5, S10 — inline (parent) — checkout/pedidos: `late_confirmed`, descuento quote, validación/expiración de alta manual, stock `manual_chat`. Evidencia: `contract.ts`, `order-read.ts`, `order-access-panel.tsx`, `qr-payment-view.tsx`, `quote-order.ts`, `order-expire-job.ts`, `stock.ts`, `create-order.ts`, `manual-order.ts`, `create-manual-order.ts`, `validate-input-data.ts`; `test:checkout` 187/187, `test:storefront` 204 pass/6 skip, `test:pagos` 222/222, `test:antifraud` 106/106.
- [x] T2 — S6, S7 — delegado (writer) — entregas manuales en `/cuenta/ordenes` y moneda del total. Evidencia: `account-giftcards.ts`, `ordenes/page.tsx`, `format-order-total.ts`, `order-chat-button.tsx`, `tests/cuenta/account-ui.test.ts`, `tests/cuenta/giftcards.integration.test.ts`; `test:cuenta` 105/105, `test:entrega` 117/117.
- [x] T3 — S8, S9, S10 — delegado (writer) — CSV de cuentas con quoting e importación del inventario con tipo de entrega. Evidencia: `admin-product-draft.ts` (`csvField` RFC 4180), `stock-units.ts`, `list-inventory.ts`, `admin-import-modal.tsx`, `tests/admin/product-drawer-editor-ui.test.ts`, `tests/admin/stock-inventory.test.ts`; `test:admin-suite` 401/401 en BD aislada `playnex_final_test`; `typecheck` y `lint` en verde.

## Log

- L1 (2026-12-20): Pedido literal del dev: «3. un Bug cuando bug hay acaos ? es mi duda en toda la web auditala y me avisas», y confirmación «3 si». Aprobado para ejecutar los arreglos claros con «continuar pues gooo con todos los puntos si necesitas subagente sin perjudicar para avanzar dale». Hallazgos claros A1–A9 asignados a S1–S9; los dudosos se reportan al dev sin tocar.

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
