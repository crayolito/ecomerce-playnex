# catalogo-variante-costo-unico — un solo «Costo base (USD)» por variante y credenciales en el alta

Objetivo: el admin carga un solo número en USD por variante y los 4 % salen de ahí; Cuentas y Códigos con entrega Inmediata se crean con su stock en el mismo paso. Compra, carrito, pedidos y entrega siguen igual.
Rama: `feat/catalogo-variante-costo-unico`. Entrega: `ask-on-risk`. Runner: `npm run sdd:verify`. Solo local: sin push, merge ni deploy.

Paths: db/migrations/0056_variant_single_cost_base.sql, db/schema.sql, .cursor/skills/database/schema/**, src/features/admin/**, src/features/vemper/**, tests/admin/**, tests/catalogo/**, tests/chat/**, tests/checkout/**, tests/entrega/**, tests/helpers/**, tests/paginas/product-description-admin.test.ts, tests/vemper/**, odd/tasks/catalogo-variante-costo-unico.md
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2026-12-30 sha256:a055bfb69965 (sellado por agente; dev dijo: "ok acepto el plan toma encunta lo sigueiten | quedo claro dale empieza | como dice en la A una sola variante como producto me quedo con esto esa varaibe tendaor un preio y los 4 % enteinde  ?")

## Specs

### S1 — Nada de lo que ya funciona se rompe

- Pedido: «no me debes romepr nada ok impeltmaion esto ahh ok se rompe pedidos se rompe subir pedi cread pedio crea tal cosas no debe romper nad apal usuario o comprador».
- No cambian el cálculo de precio del comprador (`price-resolver`), carrito, checkout, pagos, pedidos ni entrega.
- Una prueba de punta a punta cubre: crear producto → habilitar → cotizar → comprar → reservar stock → entregar.

### S2 — Un solo «Costo base (USD)»

- Pedido: «hay costo y preico base eso chipa deberi solo a ve runo deacuerod a ese mnaejr con el margen»; «esa varaibe tendaor un preio y los 4 %».
- El formulario del admin tiene un solo monto, `Costo base (USD)`: obligatorio, mayor a 0, hasta 2 decimales. Desaparecen «Precio base» y «Tipo de base».
- `final = costo base × (1 + %/100)`, redondeado a centavos. % vacío o 0 cobra el costo base.
- Se guarda como base atada al costo (`price_base_mode = 'derived'`, `cost_amount` en USD), el mismo modo que ya usan los proveedores.
- El alta y la edición de variantes del admin dejan de aceptar `costAmount`/`costCurrency` por separado: el servidor los rechaza con `VALIDATION_FAILED`.

### S3 — Proveedores

- Pedido: «aplica igual para los proveedor eos nove ?»; «el precio base es el mismo de costo».
- `Costo base (USD)` muestra el costo del sync en solo lectura. El admin edita solo los 4 %.
- El servidor rechaza una base fija nueva en variantes de proveedor. El sync no cambia.
- Supuesto: una variante de proveedor que hoy tenga base fija conserva su precio hasta que el admin guarde sus precios. Antes de un deploy se informa cuántas hay.

### S4 — Cuentas y Códigos: una sola variante

- Pedido: «como dice en la A una sola variante como producto me quedo con esto». Opción A: «Una sola variante por producto, con todas las cuentas o códigos que quieras. Otro precio o duración = otro producto».
- Vale para Manual e Inmediata. Se crea sola con el producto («Estándar»), deshabilitada: «no nace habilatia apra vernder lod ebe ectivar la eprsona».
- Manual: stock ilimitado y entrega por chat, como hoy.
- El comprador no ve la variante: «no debe ver eso».
- El modo de entrega sigue en `product_variants.fulfillment_type`. No hace falta la columna nueva que se había propuesto.

### S5 — Inmediata: credenciales en el alta

- Pedido: «si es codigo va tener que peor si es centa corrreo y contrasela va tener que poenr»; «si pues debe esta variatne tendra stock de 1 se va poder vender».
- Al crear, el mismo formulario pide las credenciales: un código por línea, o correo y contraseña por cuenta. Mínimo 1 válida. 1 credencial = 1 de stock.
- Producto, variante y credenciales se guardan juntos o no se guarda nada. Si alguna fila es inválida o está repetida, no se crea el producto y se informa la fila, sin mostrar su contenido.
- Se reusan el cifrado, la deduplicación, el límite de importación y `stock_units`. Las credenciales no aparecen en auditoría, logs ni respuestas.
- «Cargar stock» sigue disponible para sumar más después.

### S6 — Recargas manuales

- Pedido: «las variante no hay por default que sepa si o si tiene que cargar vaairatne»; «si debe ver la variatne el comprador».
- Nacen con 0 variantes. El admin crea una o varias, con `Costo base (USD)`, 4 % y stock opcional. Nacen deshabilitadas. Sin variantes habilitadas, el producto no se vende.
- Se mantienen los campos del comprador. El comprador ve las variantes habilitadas.

### S7 — Datos existentes

- Pedido: «migara a lo noveo no quiero cargar con legacy».
- La migración `0056` pasa las variantes del admin con base fija al modo de S2: el costo base toma el precio base actual y los % no se tocan. Ningún precio de venta cambia.
- El costo viejo se reemplaza cuando era distinto. No se borran filas ni variantes. Es idempotente y su `down` recupera base y precios; el costo viejo solo se recupera del dump.
- Requisito de deploy: dump previo de `product_variants` y aviso de cuántas filas cambian. El deploy lo decide el dev.

### S8 — Riesgo y pruebas

- Riesgo: ítem 1 (datos existentes), ítem 3 (contrato admin de precios) e ítem 2 (credenciales).
- Pruebas con BD real: precios idénticos antes y después de `0056`, los 4 precios, fallo a mitad del alta sin restos, dos compras en paralelo por la última unidad, permisos 401/403 y ausencia de credenciales en auditoría.
- Los asserts que hoy exigen `costAmount` opcional junto a `baseUsd`, o `baseMode: "manual"` en variantes del admin, se actualizan porque S2 cambia esa regla. Ningún otro assert se relaja.
- Al cierre: verificador independiente, skill `verificacion` y `npm run sdd:verify`.

## Tasks

- [x] **T1** (S7) — Migración `0056` y su test. Ruta: delegado, en paralelo con T2 y T3. Rollback: `down`.
- [x] **T2** (S1) — Prueba de compra de punta a punta como red de seguridad. Ruta: delegado, en paralelo con T1 y T3. Rollback: revert.
- [x] **T3** (S2, S3, S6) — Costo base único en servidor y formularios. Ruta: inline. Rollback: revert.
- [x] **T4** (S4, S5) — Credenciales en el alta Inmediata, después de T3 porque comparten archivos. Ruta: inline. Rollback: revert.
- [x] **T5** (S8) — Verificador independiente, `sdd:verify` y cierre. Ruta: delegado + inline.

## Log

- **L1** — Pedido del dev (2026-12-29): «ok acepto el plan toma encunta lo sigueiten - quiero que avnazes con agente en paralelo para avanzar lo mas rapido sin romper nada sin pisarase o perjudicarse en paralelo a la ves enteidnes nove si es que se peude - debes acatar lo crioteiro .cursor - no me debes romepr nada ok impeltmaion esto ahh ok se rompe pedidos se rompe subir pedi cread pedio crea tal cosas no debe romper nad apal usuario o comprador enteindes nove quedo claro dale empieza».
- **L2** — Corrección (2026-12-29): el plan aceptado permitía varias variantes ocultas en Inmediata, y así el comprador no podía elegir ni comprar. El dev respondió: «como dice en la A una sola variante como producto me quedo con esto esa varaibe tendaor un preio y los 4 % enteinde ?».
- **L3** — Hallazgo: el resolvedor exige margen mínimo solo a la base fija. Guardar el costo base como base fija con costo igual bloquearía ventas con 0 %; por eso S2 usa el modo atado al costo. La BD local `playnexstore_qa` no tiene `0054`, así que no hay conteo de casos reales.
- **L4** — T3 y T4 escritas test-first. Asserts del modelo viejo actualizados por S2 (precio base fijo → costo base) y S5 (Inmediata ya no nace vacía). `Paths` suma `tests/chat/**`: su test crea un producto inmediato y ahora necesita credencial.
- **L5** — Guardar una variante sin tocar precios ya no los reenvía: así, renombrar una de proveedor con base fija no mueve su precio.
- **L6** — T1 y T2 revisadas. La `0056` deja los 8 precios (4 % × USD/BOB) iguales tras `up` y tras `down`. **Aviso para el deploy:** una variante con base fija que hoy está bloqueada por vender bajo su costo viejo o bajo el margen mínimo queda vendible a ese mismo precio; hay que listarlas antes. La prueba de compra de T2 ahora carga la credencial en el alta (S5): `test:checkout` 220/220 y `test:entrega` 141/141.
- **L7** — Verificador independiente: compra, precios, migración, atomicidad y fugas sin hallazgos. Un bloqueante: `tests/paginas/product-description-admin.test.ts` contaba 2 usos de `assertHtmlBytesWithinLimit` en `catalog-admin-commands.ts`, y el alta se mudó a `create-product.ts`. Antes de tocarlo: el assert pasa a exigir la protección en cada archivo (edición y alta), no se relaja.
- **L8** — Segundo hallazgo (S5, «un código por línea»): el importador parte por coma, `;` o tabulador, así que `AAAA,BBBB` se vendía como dos medios códigos aunque la pantalla decía «1 código». El alta ahora rechaza esa línea sin mostrarla. «Cargar stock» sigue partiendo, porque un test existente lo exige: lo decide el dev.
- **L9** — Recheck del verificador: los dos hallazgos resueltos. Recibo completo en verde (26 gates), con `NEXT_PUBLIC_APP_URL=https://playnexstore.com` en el proceso porque el `.env` local apunta a localhost y el build lo rechaza. Sin revisión visual en navegador. `Estado` sigue abierta hasta el merge, que decide el dev.

```
=== RECIBO SDD ===
tree 53a264b3253ad4e18be9489efcfb730ba38a429c
head 3e20465bb3a1bf4ee2d36d66794fa587c8d387d8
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
- **L10** — Cerrada tras el deploy. Merge `6d824e4` en `main`, migración `0056` aplicada en `playnex_pgprod` (`applied=54 pending=0`) y deploy `10gZYrywAeItYSJFazMLp` en `done` con ese commit. Las 2 variantes del admin pasaron a costo base; los 1.724 porcentajes no cambiaron. El precio visible de Apex sigue en Bs 246,80.
