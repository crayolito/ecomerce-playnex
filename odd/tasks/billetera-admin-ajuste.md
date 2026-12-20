# billetera-admin-ajuste — saldo y ajuste manual de billetera desde clientes del admin

Objetivo: mostrar el saldo de billetera BOB de cada cliente en `/admin/clientes` y permitir que un admin aplique un ajuste manual (acreditación o débito) con nota, en una sola transacción atómica con `wallet_ledger` y auditoría. Branch: `feat/ajustes-dic20`. Delivery: `ask-on-risk`. Runner: `npm run typecheck`, `npm run lint`, `npm run test:admin-suite`.

Paths: src/features/admin/components/admin-customers-*.tsx, src/features/admin/application/list-customers.ts, src/features/admin/application/adjust-customer-wallet.ts, src/features/admin/actions/customer-actions.ts, src/features/admin/data/customers.ts, src/features/admin/data/wallet-adjustment.ts, src/features/admin/lib/**, tests/admin/customers*.test.ts, tests/admin/wallet-adjustment*.test.ts, tests/admin/admin-ux-shell.test.ts, tests/admin/authz-matrix.test.ts, odd/tasks/billetera-admin-ajuste.md
Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-20 sha256:a3c39bd0c1c0 (sellado por agente; dev dijo: "dale avanz y create sub agenate necesiaro sin riesgo en el procesop para temianr rapido")

## Specs

- **S1 — Saldo visible en la lista de clientes.** Pedido literal: «billetera en saldo del cliente en caso de que de administrador tiene una tarea que darle en su saldo ? lo que puede ... o dinero a la bolsa del usuario». `CustomerRowDTO` expone `walletBalanceBob` (string numeric 2 decimales, `0.00` si no tiene fila en `wallets`), obtenido con LEFT JOIN sin ampliar la allowlist a datos sensibles. La tabla admin muestra una columna `Saldo` con `walletBalanceBob` y moneda `BOB`. Los tests existentes que construyen `CustomerRowDTO` se actualizan con el campo nuevo; no se debilita ningún assert.
- **S2 — Acción de ajuste manual atómica y auditada.** Server Action `adjustCustomerWalletAction` invocada desde `/admin/clientes` (menú de acciones por fila → «Ajustar saldo»): input estricto `{ userId: uuid, direction: "credit" | "debit", amount: string decimal > 0 con hasta 2 decimales, note: string trim 1..200, idempotencyKey: uuid }`. Corre con `runAdminMutation` (sesión admin, rate limit, validación, TX + `audit_log`), acción `admin.wallet.adjust`, entidad `wallet`. Guardas: el cliente debe existir, no estar borrado ni anonimizado, no ser admin, y no ser el propio actor (`USER_ACTION_NOT_ALLOWED`/`USER_NOT_FOUND`). En la TX: asegura fila `wallets` (`INSERT ... ON CONFLICT DO NOTHING`), bloquea la fila `SELECT ... FOR UPDATE`, verifica idempotencia en `wallet_ledger` por `idempotency_key` (`admin_adjustment:${userId}:${idempotencyKey}`) devolviendo el resultado previo si coincide (y rechazando si el payload difiere), calcula monto firmado (credit positivo, debit negativo), e inserta en `wallet_ledger` con `entry_type='admin_adjustment'`, `idempotency_key`, `note`, `created_by = actor.userId`. El trigger `trg_wallet_ledger_apply` actualiza `wallets.balance` y su CHECK frena el sobregiro; si el saldo quedaría negativo se responde `INSUFFICIENT_WALLET` (409) sin insertar ledger ni modificar saldo. El DTO de salida es `{ userId, balanceBefore, balanceAfter, ledgerId }` (strings de 2 decimales para saldos). Nunca se acepta `created_by`, saldo ni precio desde el cliente.
- **S3 — UI clara con doble submit bloqueado.** El modal «Ajustar saldo» muestra saldo actual, selector Acreditar/Debitar, monto en Bs, nota obligatoria, error de action visible y botón deshabilitado mientras se envía. Al éxito muestra toast y refresca la lista. La acción solo se ofrece a filas moderables (no admin/self/anonimizado). Mantiene tokens y clases admin existentes; sin literales visuales nuevos. Los tests de tabla/UI se actualizan sin quitar asserts existentes.
- **S4 — Riesgo y verificación.** `Risk: items 1, 2 and 6` (dinero/ledger append-only, autorización admin y atomicidad; requiere test contra BD real). Agregar tests con harness PG (gated como el resto de tests admin) para: ver saldo tras acreditar/debitar, débito que deja saldo negativo rechazado sin escrituras, idempotencia (mismo key no duplica), no-admin rechazado, auditoría creada, y render/estructura UI. Correr tests focales + typecheck/lint.

## Tasks

- [x] T1 — S1, S2, S3, S4 — delegated writer — Saldo en clientes, acción de ajuste con ledger/auditoría y UI modal. Risk: items 1, 2 and 6. Evidencia: `list-customers.ts`, `customers.ts` (LEFT JOIN wallets), `wallet-adjustment.ts`, `adjust-customer-wallet.ts`, `customer-actions.ts`, `admin-customers-*.tsx`; `tests/admin/wallet-adjustment.test.ts` (7 PG reales), `wallet-adjustment-ui.test.ts`, `customers-list.test.ts`, `authz-matrix.test.ts` añadida en `AUTHZ_MATRIX`; focales 33/33.

## Log

- **L1 — Original request:** «dale avanz y create sub agenate necesiaro sin riesgo en el procesop para temianr rapido». Pedido previo que autoriza: «billetera en saldo del cliente en caso de que de administrador tiene una tarea que darle en su saldo ?».
- **L2 — Verificación (2026-12-20):** `npm run typecheck` OK; `npm run lint` 0 errores (36 warnings preexistentes); focales de billetera/authz/clientes/UI 33/33 con PG real (acreditar, debitar, débito insuficiente sin escrituras, rollback de wallet, idempotencia/conflicto, guardas no-admin/self/admin/anonimizado, validación estricta, auditoría). `AUTHZ_MATRIX` actualizada con `adjustCustomerWalletAction`. `npm run test:admin-suite`: 396/397, única falla ajena preexistente `tests/admin/stock-inventory.test.ts:214` (seed fuera de `LIMIT 100`; archivo no tocado). `Risk: items 1, 2 and 6` verificado con tests contra BD real.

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
