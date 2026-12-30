# stock-codigos-una-linea — un código por línea también en «Cargar stock»

Objetivo: en productos de códigos, «Cargar stock» guarda cada línea como un código completo. Si una línea trae coma, punto y coma o tabulador, esa línea se rechaza y no se parte. Compra, carrito, pedidos y entrega no cambian.
Rama: `feat/catalogo-variante-costo-unico`. Entrega: `ask-on-risk`. Runner: `npm run sdd:verify`. Solo local: sin push, merge ni deploy.

Paths: src/features/admin/domain/stock-import.ts, src/features/admin/components/admin-import-modal.tsx, src/features/admin/lib/admin-product-draft.ts, tests/admin/stock-domain.test.ts, tests/admin/stock-import.test.ts, tests/admin/delivery-mode-ui.test.ts, odd/tasks/stock-codigos-una-linea.md
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2026-12-30 sha256:0b7fdef38851 (sellado por agente; dev dijo: "ok dale")

## Specs

### S1 — Un código por línea en «Cargar stock»

- Pedido: «¿Lo dejamos igual que el alta: un código por línea, y si hay coma, punto y coma o tabulador, no guarda y te avisa?» → «ok».
- En un producto de códigos, cada línea no vacía es un código. Los espacios de los bordes se ignoran. Una línea vacía no cuenta.
- Si la línea trae coma, punto y coma o tabulador, se rechaza esa línea y las demás válidas se guardan, igual que cualquier otro rechazo de «Cargar stock». El aviso nombra el número de línea y no muestra el código.
- Una primera línea que sea solo la cabecera (`Código`, `Code`, etc.) se ignora, igual que hoy.
- Una tabla CSV con cabecera y columnas iguales se sigue rechazando por forma, como hoy: un producto de códigos guarda una sola columna.
- El alta de producto de códigos sigue exigiendo un código por línea. Si una línea trae esos caracteres, no se crea el producto.

### S2 — Qué no cambia

- Cuentas, recargas, compra, carrito, checkout, pagos, pedidos, entrega y el precio del comprador siguen igual.
- El cifrado, la detección de duplicados y el límite de 20 importaciones por hora no cambian.
- Ningún código aparece en auditoría, logs ni respuestas.

### S3 — Riesgo y pruebas

- Riesgo: ítem 2 (credenciales de stock) e ítem 3 (cambia cómo «Cargar stock» interpreta el texto de códigos).
- Los tests que hoy exigen partir `COD-1, COD-2` o `Código,LIC-1,LIC-2` en varios códigos se actualizan porque S1 cambia esa regla. Ningún otro assert se relaja.
- Pruebas con BD real: un código con coma no se guarda partido; un lote de líneas válidas se guarda; el rechazo no muestra el código.

## Tasks

- [x] **T1** (S1, S2, S3) — Parser de códigos por línea, aviso en el formulario y tests. Ruta: inline. Rollback: revert.

## Log

- **L1** — Pedido del dev (2026-12-29): «¿Lo dejamos igual que el alta: un código por línea, y si hay coma, punto y coma o tabulador, no guarda y te avisa?» → «ok».

- **L2** — Implementación test-first. El parser de códigos guarda una línea por código y rechaza `SPLIT_CODE` sin el contenido. Suite admin 471/471. Verificador independiente: S1–S3 en verde, sin bloqueantes. El formulario de «Cargar stock» deja enviar; el servidor rechaza la línea y el aviso muestra `Fila N: SPLIT_CODE` sin el código.

- **L3** — Recibo completo en verde (26 gates), con `NEXT_PUBLIC_APP_URL=https://playnexstore.com` en el proceso. Spot-check del padre: los 3 archivos del verificador, 44/44. Sin revisión en navegador. `Estado` sigue abierta hasta el merge, que decide el dev.

```
=== RECIBO SDD ===
tree c8a368f36367819847ac135e876c3f6fd9bf8033
head c3aacfbdd2d823ef84319509eda45b562198f3cf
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
```
- **L4** — Recibo repetido antes del commit, con el Log ya escrito.

```
=== RECIBO SDD ===
tree 94308422a003ac53ca1445227066667132455cf2
head c3aacfbdd2d823ef84319509eda45b562198f3cf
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
```
- **L5** — Cerrada junto con el mismo deploy `6d824e4`. El arreglo de un código por línea quedó en producción con el resto del alta.
