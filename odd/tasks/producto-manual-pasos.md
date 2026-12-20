# producto-manual-pasos — alta de producto manual en dos pasos y carga de stock clara

Objetivo: clarificar el alta/edición de productos manuales: pasos explícitos, nombres de tipo claros, carga de cuentas con correo/contraseña y botón duplicar, códigos por línea o archivo, campos del comprador solo en recargas y stock numérico también en recargas. Branch: `feat/ajustes-dic20`. Delivery: `ask-on-risk`. Runner: `npm run typecheck`, `npm run lint`, `npm run test:admin-suite`, `npm run test:catalogo`, `npm run test:checkout`, `npm run test:storefront`.

Paths: src/features/admin/components/admin-product-drawer.tsx, src/features/admin/components/admin-product-variants.tsx, src/features/admin/components/admin-import-modal.tsx, src/features/admin/components/admin-inventory-view.tsx, src/features/admin/data/catalog-admin-ops.ts, src/features/admin/lib/admin-product-draft.ts, src/features/checkout/lib/create-order.ts, tests/admin/**, tests/catalogo/**, odd/tasks/producto-manual-pasos.md
Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-20 sha256:575ae62acf6c (sellado por agente; dev dijo: "dale avanz y create sub agenate necesiaro sin riesgo en el procesop para temianr rapido")

## Specs

- **S1 — Nombres claros en «Tipo de entrega manual».** Pedido literal: «en tipod de entgar maunla en nuevo procuto no queire esos nombre "Cuetna Streaming " GifrCard "Recargas" esos 3 con calridad no s eproq ue hay produco de prooveod o legal nada que ver eso mismo». El selector de tipo manual de un producto nuevo muestra solo tres opciones claras: `Cuentas (correo y contraseña)`, `Códigos o licencias` y `Recargas manuales`; no ofrece la opción de proveedor/legado al crear. Al editar un producto legado sin tipo se conserva un ítem `Sin clasificar (legado)` para no cambiar su valor. Se actualizan los asserts de copy que exigían los nombres anteriores en `tests/admin/product-drawer-editor-ui.test.ts` porque S1 cambia esa copy.
- **S2 — Alta en dos pasos visibles.** Pedido literal: «al crear un prouco nuevo tube que lenar lo rpeirmi recine me meustra variante s». En `/admin/productos/nuevo` el editor muestra «Paso 1 de 2 · Datos del producto» y el botón principal dice «Guardar y continuar al paso 2»; tras crear redirige a `/admin/productos/[id]?tab=variants`, donde se muestra «Paso 2 de 2 · Stock y variantes». No cambian las actions ni la autorización.
- **S3 — Importación de cuentas con campos correo y contraseña, stock por unidad y botón Duplicar.** Pedido literal: «Aver a la hroa de improta unidani de la cuence stremgin un aprtao clarito de corroe y contraseña agreag tenemo 1 stock enteinde nove ? ... en cuentas y contron cuent stein un boton duplciar va carea autoatmi otro por si queri mismo precio nove ? directo solo cambi correoy contrseña». Para `account_pool`, el modal de importación muestra un formulario por unidad con campos `Correo` y `Contraseña`, botón `Agregar unidad` (suma una fila al lote), contador de unidades listas y, por fila, botón `Duplicar` que copia correo y contraseña en una nueva fila editable, más `Quitar`. Al importar convierte cada fila en `correo,contraseña` una por línea respetando el parser existente; cada fila válida suma una unidad de stock.
- **S4 — Importación de códigos por línea o archivo.** Pedido literal: «1231231\n123123 ... El salto de lien indincain 2 codigo». Para `code_pool`, el modal indica que cada línea es un código (también acepta archivo `.txt`/`.csv`), cuenta líneas no vacías y conserva el rechazo de duplicados del servidor.
- **S5 — Campos del comprador solo en recargas.** Pedido literal: «ahora los campao que debe competlao el compraod eso solo va en recargars para reacargar en cuentas y contron ... en entega manuale so recarga medjo ese tipod e produco creado manual solo se pide cmapos nada mas enteine nove ? y se le agrega variane tipo como vemper ? enteinde un variante cantiadn de stock como para recargar p rude y los campsoreqquerid para el comprador». El editor de `input_schema` (`Campos que debe completar el comprador`) solo se muestra para `manual_topup` y para variantes de proveedor Vemper; en `account_pool` y `code_pool` no se muestra ni se envía. En `manual_topup` la variante permite `stockQuantity` numérico entero ≥ 0 o vacío (sin tope), y el servidor deja de rechazar `stockQuantity` no nulo para `manual_topup`; el cálculo de disponibilidad existente (`stock_quantity IS NULL OR > 0`) sigue siendo la fuente.
- **S6 — Riesgo y verificación.** `Risk: items 1, 3 and 6` (contrato de variantes/stock en admin, validación de servidor y tests de UI/admin). Se corren tests focales y typecheck/lint.

## Tasks

- [x] T1 — S1, S2 — delegado — Nombres del selector y pasos visibles del editor. Risk: item 3 (copy/estructura de UI admin). Evidencia: `admin-product-drawer.tsx` (3 opciones claras, placeholder obligatorio, «Paso 1 de 2», «Guardar y continuar al paso 2», redirección a `?tab=variants`); tests `product-drawer-editor-ui` y `product-dedicated-page` verdes.
- [x] T2 — S3, S4 — delegado — Modal de importación especializado para cuentas (correo/contraseña, agregar/duplicar) y códigos por línea/archivo. Risk: item 3 (contrato de texto de importación). Evidencia: `admin-import-modal.tsx`, `admin-product-draft.ts` (`serializeAccountPoolRows`, `countCodePoolLines`, filas parciales); tests focales verdes.
- [x] T3 — S5 — delegado — Campos del comprador solo para recarga/proveedor y stock numérico en `manual_topup`. Risk: items 1 and 3 (persistencia/validación de stock de variante). Evidencia: `admin-product-variants.tsx`, `catalog-admin-ops.ts` (se quitó el rechazo de `stockQuantity` en `manual_topup`); `tests/catalogo/admin-variant-fields-ui.test.ts` verde.

## Log

- **L1 — Original request:** «dale avanz y create sub agenate necesiaro sin riesgo en el procesop para temianr rapido». Pedidos previos que autorizan los alcances: «al crear un prouco nuevo tube que lenar lo rpeirmi recine me meustra variante s»; «Aver a la hroa de improta unidani ... boton duplciar»; «El salto de lien indincain 2 codigo ... campo que debe comprelo eos solo para recargar»; «en entega manuale so recarga ... variante cantiadn de stock ... y los campsoreqquerid para el comprador».
- **L2 — Verificación (2026-12-20):** implementado por subagente en superficies permitidas; `npm run typecheck` OK; `npm run lint` 0 errores; tests focales admin/catálogo 50/50 (`product-drawer-editor-ui`, `product-dedicated-page`, `product-editor-content`, `product-cover-import`, `admin-variant-fields-ui`). `test:admin-suite`: 386/387 con única falla ajena preexistente en `tests/admin/stock-inventory.test.ts:214`.

- **L3 — Regresión detectada por `sdd:verify` (2026-12-20):** `tests/catalogo/admin-catalog.test.ts` A3 seguía exigiendo el rechazo de `stockQuantity` en `manual_topup`, contrario a S5. Se actualizó el assert para verificar que guarda `stock_quantity = 3` (sin relajar otros checks).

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
