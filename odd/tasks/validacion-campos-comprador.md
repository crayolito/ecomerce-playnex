# validacion-campos-comprador — validación de campos del comprador en el servidor para todas las variantes

Objetivo: validar el `input_data` del comprador contra el `input_schema` de la variante en el servidor al crear el pedido, para todas las variantes (no solo recargas manuales), de modo que un campo requerido faltante o inválido no llegue al proveedor. Branch: `feat/ajustes-dic20`. Delivery: `ask-on-risk`. Runner: `npm run typecheck`, `npm run lint`, `npm run test:checkout`, `npm run test:entrega`, `npm run test:vemper`.

Paths: src/features/checkout/lib/create-order.ts, src/features/checkout/lib/**, src/features/product-detail/lib/input-schema.ts, tests/checkout/**, tests/entrega/**, odd/tasks/validacion-campos-comprador.md
Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-20 sha256:a624e0c8cee2 (sellado por agente; dev dijo: "dale avanz y create sub agenate necesiaro sin riesgo en el procesop para temianr rapido")

## Specs

- **S1 — Validación server-side de `input_data` contra `input_schema` en toda variante.** Pedido literal: «es que a la hora de agreag al carrido son campso reqeutido eos los del api de vemepro pero son validados o no ? ... si le manda mal el comprao va salir mal nos va culpar». En `createOrder`, cada línea se valida contra el `input_schema` persistido de su variante (no solo `manual_topup`): campos `required` deben venir no vacíos; `email` debe tener formato de email; `number` debe ser decimal finito (solo permitido en `manual_topup` como hoy); se recortan valores; claves desconocidas se rechazan con `INPUT_DATA_INVALID` y `fields` por clave; un esquema inválido para el tipo de producto se rechaza con `INPUT_DATA_INVALID`. La validación corre antes de crear el pedido y de reservar stock, dentro o antes de la TX, sin confiar en el cliente. Se conserva el contrato de errores (`BusinessError` con `INPUT_DATA_INVALID` y `fields`) y los límites genéricos de borde existentes.
- **S2 — Compatibilidad y regresión.** Los flujos de variantes sin `input_schema` (arreglo vacío) siguen aceptando `inputData` vacío; si traen claves, se rechazan por desconocidas. Se agregan pruebas RED→GREEN para requerido faltante, email inválido, número inválido, clave desconocida y happy path de proveedor con campos válidos. No se llama a la API externa de Vemper dentro de la TX; la validación semántica final del proveedor sigue siendo su responsabilidad.
- **S3 — Riesgo y verificación.** `Risk: items 2, 3 and 6` (frontera de checkout/pedidos, contrato de error y cobertura de regresión). Se corren tests de checkout/entrega/vemper y typecheck/lint.

## Tasks

- [x] T1 — S1, S2, S3 — inline — Validación genérica de `input_schema` en `createOrder` y tests de casos de error/happy path. Risk: items 2, 3 and 6. Evidencia: `validate-input-data.ts`, `create-order.ts`, `tests/checkout/validate-input-data.unit.test.ts` y caso de integración en `tests/checkout/create-order.test.ts`; `npm run test:checkout` 186/186.

## Log

- **L1 — Original request:** «es que a la hora de agreag al carrido son campso reqeutido eos los del api de vemepro pero son validados o no ? revisame eso tien su valdiacion o no ?de estosc campso la api de fvempero si le manda mal el comprao va salir mal nos va culpar quedo claor ?» y autorización «dale avanz y create sub agenate necesiaro sin riesgo en el procesop para temianr rapido».
- **L2 — Verificación (2026-12-20):** `validateCheckoutInputData` se ejecuta para toda variante con `input_schema` antes de crear el pedido/reservar stock; rechaza requeridos faltantes, emails y números inválidos, claves desconocidas y esquemas inválidos con `INPUT_DATA_INVALID` + `fields`. `npm run test:checkout` 186/186 (incluye unitarios y el test de integración de variante no-topup); typecheck OK; lint 0 errores. Se ajustó el test nuevo para contar pedidos solo del invitado del caso (no `count(*)` global).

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
