# precios-region-entrega-billetera-usd — 4 precios por región y rol, entrega inmediata propia y billetera en USD

Objetivo: cada variante cobra uno de 4 precios (Bolivia/extranjero × cliente/revendedor) calculados con % sobre un precio base en USD; Cuentas y Códigos del admin se crean con entrega manual o inmediata; la billetera guarda el saldo en USD. Sin romper flujos de admin ni de comprador.
Rama: `feat/precios-region-entrega-billetera-usd`. Entrega: `ask-on-risk`. Runner: `npm run sdd:verify` (suites en `.cursor/sdd.receipt.json`). Solo local: sin producción ni deploy.

Paths: db/migrations/**, db/schema.sql, db/SCHEMA-NOTES.md, .cursor/skills/database/schema/**, src/features/product-detail/**, src/features/admin/**, src/features/vemper/**, src/features/checkout/**, src/features/cart-view/**, src/features/shop-home/**, src/features/category-listing/**, src/features/entrega/**, src/features/chat/**, src/features/cuenta/**, src/features/account/**, src/features/order-confirmation/**, src/features/payments/**, src/features/antifraud/**, src/lib/currency/**, src/lib/catalog/**, src/lib/account/**, src/lib/errors/**, src/lib/email/**, src/app/(shop)/**, src/app/(admin)/**, src/app/(cuenta)/**, src/app/(preview)/**, src/app/api/orders/**, src/app/api/account/**, src/app/api/admin/**, src/app/api/catalog/**, src/app/api/chat/**, src/app/api/wallet/**, data/admin.types.ts, data/admin.ts, data/cart-view.ts, data/cart-view.types.ts, data/checkout.types.ts, data/product-detail.ts, data/product-detail.types.ts, data/order-confirmation.ts, data/order-confirmation.types.ts, data/account.ts, data/account.types.ts, data/shop-home.types.ts, data/home-editable.types.ts, tests/acceso/**, tests/admin/**, tests/antifraud/**, tests/catalogo/**, tests/chat/**, tests/checkout/**, tests/cuenta/**, tests/entrega/**, tests/helpers/**, tests/home-editable/**, tests/lib/**, tests/observabilidad/**, tests/ops/**, tests/paginas/**, tests/pagos/**, tests/security/**, tests/storefront/**, tests/support/**, tests/theme/**, tests/vemper/**, scripts/audit-seed-explain.mjs, scripts/seed-home-editable.mts, scripts/cleanup-old-pool-local.mjs, stryker.reembolsos.config.json, odd/tasks/precios-region-entrega-billetera-usd.md
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2026-12-29 sha256:5b63842f8554 (sellado por agente; dev dijo: "ok")

## Specs

Las marcas **(propuesta)** son decisiones que el pedido dejó abiertas. Se confirman al aprobar estas Specs.

### S1 — Reglas para todo el trabajo

- Pedido: «todo flujo incluvaor no debe ser roto ejemo si se toco produco no se debe roper ni e carito ni ad ani a nivel admin o comprado»; «debes recepton .cursor para todo»; «si peude trabaja rapido en paralrel lanzaon sub agentes pero solo si es seguro que no se pisen».
- Catálogo, home, carrito, checkout, recompra, alta manual admin, pedidos, pagos, reembolsos, entrega, chat, cuenta y billetera siguen funcionando.
- USD sigue siendo la moneda de cobro. Bs sigue siendo vista calculada con la tasa del admin (`bobEquivalentFromUsd`).

### S2 — Precio base + 4 porcentajes por variante

- Pedido: «todo producot debe tener  4 precio en dolares si es Boliviano (cliente - revendedor) si es extrejero (clietne -revenedono) se va poner bajo porcejar al precio principal»; «al crear una variante este tendra un precio obligatorio»; «2. si en cada variante»; «3. si tambine de los proveedor»; «todos los produco 4 tipso de precios tiene».
- Aplica a todas las variantes: admin, recargas y proveedor.

| Regla | Detalle |
|---|---|
| Fórmula | **El % se suma:** `final = base × (1 + %/100)`. Base 100 USD y 2% → **102 USD**. Pedido: «si el repcio base de una variatne cuesta no se 100 dolares ok para el revendenorn sera en procoen +2%»; «2. que no se aumtan al precio base puee ese porcentaje cual menos xd»; «si pues toma el precio base un preoceon deacauaero a eso». |
| % vacío o 0 | Paga el precio base. Pedido: «si no le poner o es precio base de la variante va tomas puede aplcair para un cliente bolviano o extejaro  o revendenron». |
| Rango | 0 a 1000, hasta 4 decimales (mismo tope que el vínculo de proveedor). Sin negativos. |
| Redondeo | Half-up a centavos en SQL, el mismo de `deriveAmountUsd`. Nada de float. |
| Base admin | Monto USD obligatorio en cada alta o edición de precios desde el admin. El costo sigue opcional. |
| Base proveedor | **(propuesta)** Es el costo del proveedor y se actualiza solo con el sync. Al importar, los 4 % arrancan con `store_settings.default_commission_pct`, como hoy. |
| Guardas | Se mantiene el piso de costo. El margen mínimo se evalúa sobre el precio final cuando el admin cargó una base fija con costo; una base atada al costo se comporta como el modo `derived` de hoy. |
| Admin | Base + 4 casilleros de %, con el precio final en vivo al lado y su equivalente en Bs. Pedido: «claro le apre aun ladot cuanto es el preico final». El vínculo de proveedor también usa los 4 %. |
| Comprador | Recibe solo su precio final. La base, el costo, los % y los otros precios no salen hacia el comprador. |

- El contrato admin reemplaza `slots { clientUsd, resellerUsd }` por base + 4 %. Se valida con allowlist en servidor.

### S3 — Quién paga qué precio

- Pedido: «si no esta logeado vera como un cliente normal claro no necesta estar logeado para saber si es un usuario bolviaino enteinde nove ? eso la web sabe identificar».
- Rol: sale de la sesión en servidor. Sin sesión u otro rol → cliente.
- Región para el precio: la decide el servidor por **IP pública**. La cookie de geolocalización solo se usa si la IP no da país, porque hoy la escribe el navegador y cualquiera puede cambiarla. Sin país → extranjero **(propuesta**, igual que la moneda hoy). Limitación aceptada: con VPN se puede aparentar otro país.
- Cambiar a mano la moneda de vista (Bs/USD) no cambia la región del precio.
- Se pide geolocalización al navegador si no hay país por IP ni cookie geográfica, aunque ya haya moneda elegida.
- El mismo cálculo corre en home, listados, producto, carrito, cotización, creación de pedido y recompra. Sin caché compartida entre requests. El precio enviado por el cliente nunca se usa.
- Cada pedido nuevo guarda la región usada (`orders.price_region`, nullable para históricos) y entra en el hash de idempotencia.
- **(propuesta)** En el alta manual de pedidos el admin elige la región (Bolivia o extranjero), porque la IP del admin no sirve.
- **(propuesta)** La vista previa admin de la home usa la región que corresponde a la moneda por defecto de la tienda (BOB → Bolivia, USD → extranjero).

### S4 — Se va el descuento global de revendedor

- Pedido: «se va ese orecio ni modo».
- Cotización, checkout y alta manual dejan de aplicar `store_settings.reseller_discount_pct`. El campo sale de `/admin/configuracion`.
- Los ítems nuevos guardan el precio final como `list_price` y `unit_price`, con descuento 0. Los pedidos históricos conservan sus montos y descuentos.

### S5 — Precios de productos existentes

**(propuesta)** Se conservan los precios actuales de cliente y revendedor. Bolivia y extranjero arrancan iguales.

- Slots `derived` (todo proveedor importado): la base queda atada al costo y cada margen actual pasa a su par de %.
- Slots fijos o mixtos: base = el menor de los dos precios actuales; el otro recibe el % que reproduce su precio (puede diferir 1 centavo en montos muy altos). Un proveedor con precio fijo también queda con base fija, para no mover su precio.
- Si falta uno de los dos slots, el faltante toma el mismo precio del otro. Hoy ese faltante bloquea la compra. Si faltan ambos, sigue `VARIANT_PRICE_INCOMPLETE`.
- Las columnas viejas se conservan sin `DROP` y se dejan de leer. No hay `contract` en esta etapa.

### S6 — Entrega manual o inmediata en Cuentas y Códigos

- Pedido: «1. todos menos el de recarga se queda como esta»; «5. si solo una ves no se peude cambiar»; «tu opinion sobre netflix me la quedo hagamo como decis».
- Al crear `account_pool` o `code_pool`, el admin elige además **Manual** o **Inmediata**. Vale para todo el producto, queda fijo y el servidor rechaza cambiarlo. Se guarda en el `fulfillment_type` existente, sin migración.

| | Manual (`manual_chat`) | Inmediata (`own_stock`) |
|---|---|---|
| Variante | Una interna automática «Estándar» | Una interna automática «Estándar» |
| Stock | Ilimitado (`stock_quantity NULL`). Pedido: «4. ilmimtai cuadno lo crea el adm es entega manual el sotkc de esta vainai por defaule e ilitamdi» | 1 cuenta o 1 código cargado = 1 unidad |
| Precio | S2, en el alta y en la edición | S2, en el alta y en la edición |
| Entrega | Chat actual: botón por ítem, modal y mensaje de entrega | Automática tras el pago, con reserva y entrega atómicas existentes |

- Inmediata: el admin carga unidades de a una o en lote (correo y contraseña, o código), ve disponibles/reservadas/entregadas y puede anular. Se reusan `stock_units`, cifrado, deduplicación y `AdminImportModal`. Una credencial idéntica repetida se sigue rechazando. Sin unidades → agotado.
- El comprador ve lo entregado en su pedido, con etiquetas claras (Correo y Contraseña, o Código). Las credenciales no aparecen en logs, auditoría ni listados.
- Manual: **(propuesta)** los productos nuevos no llevan tope numérico. Los existentes conservan su tope actual y el admin puede pasarlo a ilimitado; así un producto agotado no se abre solo.
- Recargas (`manual_topup`) mantienen variantes, campos, stock y entrega actuales. Los productos legados sin tipo y los de proveedor mantienen su entrega y stock.

### S7 — El comprador no ve variantes en Cuentas y Códigos

- Pedido: «3. no pues el compradornno vera eso para que vera para cuentas o codigo no vera solo vera esa varian paa tipo de productos recargas si hablo por ela dmin claro tambin lasviarn del praovedero».
- En productos `account_pool`/`code_pool` del admin se oculta el selector de paquete en la página del producto y el nombre «Estándar» en carrito, checkout, confirmación y pedidos del comprador. Se siguen mostrando precio y disponibilidad.
- Recargas y proveedor siguen mostrando sus variantes.

### S8 — Pedidos mixtos

- Pedido: «la entreg manual te lo deja a tu critoerio ... ten encunet eso que debe sera para un peduide peude tener mixtos entregas inmedanitnei cread por un adm o de un proveedor o tambine manuales».
- Cada ítem sigue su propio camino de entrega. Lo inmediato sale tras el pago y el antifraude vigente. Los ítems manuales comparten el único chat del pedido, cada uno con su botón y modal.
- Todo lugar que deduzca «es manual» por el tipo de producto pasa a mirar el `fulfillment_type` del ítem. Un ítem inmediato nunca aparece para entregar en el chat.
- El pedido se cierra cuando todos sus ítems están entregados o cancelados (regla actual). Un fallo de proveedor no frena los demás ítems.

### S9 — Billetera en USD

- Pedido: «La Billtera no deberia excluir todo es en doalres si es BOlviai su billtera sera en Bolviainso pero como te digo el equvialente princiasl es dolares»; «incluilo en esta etapa con cuidad asumido todo no quiero que rompas despues algo».

**Conversión única**
- Cada saldo Bs se convierte con la última tasa publicada, half-up a centavos **(propuesta)**; un saldo positivo que daría 0 queda en 0.01 USD. Si hay saldos y no hay tasa, la migración falla sin cambios.
- Las filas históricas del ledger no se tocan (append-only). Se agrega un asiento de conversión por billetera con saldo, que deja registrados los Bs de origen, la tasa y los USD resultantes.
- Saldo y movimientos USD van en columnas nuevas. Tras la conversión, la base rechaza movimientos nuevos en Bs, para que una versión vieja de la app no mezcle monedas.
- Siguen las garantías actuales: saldo ≥ 0, saldo solo por ledger, idempotencia y un asiento por evento. Totales antes y después se concilian en la misma migración.
- El `down` solo es posible si no hubo movimientos USD posteriores a la conversión.

**Movimientos**

| Flujo | Regla |
|---|---|
| Pagar pedido USD | Debita `orders.total` exacto en USD, con el lock y la verificación de saldo actuales. |
| Pagar pedido histórico BOB | Se debita el equivalente USD con `orders.fx_rate_to_bob` (half-up). |
| Recargar | Se acredita `base_usdt`, que es lo que el cliente paga, sin el sufijo identificador. Vale también para recargas pendientes o en revisión. |
| Pedir recarga | El monto se ingresa en la moneda que ve el usuario. En Bs se cotiza como hoy y se le muestra cuánto USD se acredita. En USD, `base_usdt` es ese monto y `amount_bob` es su equivalente. |
| Límites y antifraude de recarga | **(propuesta)** Siguen los límites fijos actuales (Bs 20–500, Bs 1.000/día, revisión desde Bs 250) evaluados sobre `amount_bob`. En vista USD se muestran convertidos. |
| Reembolsar pedido USD | Se guarda `refunds.amount_usd` prorrateado sobre el total USD pagado y se acredita ese monto. `amount_bob` se mantiene como referencia. Aplica también a solicitudes abiertas. |
| Reembolsar pedido histórico BOB | El crédito USD sale de `amount_bob` con `orders.fx_rate_to_bob`. |
| Ajuste admin | En USD, con la misma auditoría, motivo e idempotencia. El tope técnico por ajuste no cambia. |

**Vista**
- El cliente ve saldo y movimientos en su moneda efectiva (la misma de la tienda). Bs = USD × tasa vigente. Si la tasa sube o baja, el número en Bs cambia aunque el saldo USD siga igual. Sin tasa, se muestra en USD con aviso.
- Los movimientos anteriores a la conversión se muestran en Bs, marcados como históricos.
- El admin ve saldos y movimientos nuevos en USD. Se cubren header, cuenta, billetera, checkout, clientes, reembolsos, chat, cola antifraude y correos donde aparezca el monto.
- Los campos nuevos llevan `Usd` en el nombre; ningún campo `*Bob` pasa a transportar dólares.
- Fuera de alcance: retiros, transferencias y un riel QR nuevo.

### S10 — Seguridad, datos y pruebas

- Se mantienen authz, auditoría admin, rate limits e idempotencia existentes. Errores con `code` y `correlationId`; se reusan códigos existentes siempre que apliquen.
- Tamaño: grande. Riesgo: item 1 (migraciones y conversión de saldos), item 2 (región como dato de precio, credenciales en stock), item 3 (contratos de admin, checkout y billetera), item 4 (saldo y stock concurrentes).
- Datos: migraciones aditivas e idempotentes desde `0053`, con `down`, grants si hacen falta y esquema regenerado. Antes de aplicarlas en producción hará falta dump previo y OK aparte; esta aprobación no cubre producción.
- Nivel 3: concurrencia en BD real (stock inmediato, pagos simultáneos con billetera, recarga o reembolso repetido), reversión ante fallo parcial, contrato front↔back y property test de las invariantes (final ≥ base; suma de reembolsos = total pagado; saldo = suma de movimientos USD). El único cambio de tiempo es seguir usando el vencimiento de reserva existente. Mutation testing en los módulos ya configurados de precios, checkout, stock y pagos.
- Seguridad: manipular precio, rol, región o monto en el body no tiene efecto; cookie geográfica falsa no pisa la IP; acceso admin sin rol se rechaza; un usuario no ve la entrega ni la billetera de otro.
- Regresión: las fixtures de tests que crean variantes o billeteras pasan a los campos nuevos. Se actualizan solo los asserts que fijan lo que estas Specs cambian: slots cliente/revendedor, descuento global, stock obligatorio y ausencia de importación en Cuentas/Códigos, selector de variante única y billetera en Bs. Cada cambio se anota en el Log; ningún otro assert se relaja.
- Revisión en navegador de admin, compra mixta y billetera.

## Tasks

- [x] T1 — S6, S8 — delegado, en paralelo con T2 — Entrega inmediata y stock ilimitado manual, de punta a punta (backend e interfaz admin de entrega y stock). Commit `c025c6d`. Rollback: revert.
- [x] T2 — S9, S10 — delegado, en paralelo con T1 — Billetera USD de punta a punta (migración, movimientos, lecturas e interfaz). Commit `c025c6d`. Rollback: revert + `down`.
- [x] T4 — S2, S3, S4, S5 — delegado — Migración de precios, resolvedor, región, checkout, escritura admin/proveedor, retiro del descuento global e interfaz admin de precios. Commit `24a3f11`. Rollback: revert + `down`.
- [x] T6 — S7, S8 — delegado — Tienda y pedidos sin variante visible; estado por ítem. Commit `075c0b8`. Rollback: revert.
- [x] T7 — S1, S10 — inline + delegado + verificador independiente — Suites completas, mutation, navegador y recibo. Commit `15fca18`. Rollback: n/a.

## Log

- L1 (2026-12-28): Pedido original: «los producto solo deben estar en dolares me dijeron lo siguiente si se puede o si ya esta acutalmente me dijeron todo producot debe tener  4 precio en dolares si es Boliviano (cliente - revendedor) si es extrejero (clietne -revenedono) se va poner bajo porcejar al precio principal si es que existe un precio principal» / «ahora me diejron el administr a la hora de crear un producto va tipo de produco tipo de entrega va escoger si es manual actualmen la web ya la tiene ... pero me dijo quiere inmediainte cuadno escoga esto el adminitnro va poder cargar stock limitado si es entregan manual es ilimitado ahora el va tener que agregar variatne todos los tipo de producto excepto aqui se excluye unicamente al recargas despeus a todos los demas si aplica esto». Arranque: «ok - todo flujo incluvaor no debe ser roto ejemo si se toco produco no se debe roper ni e carito ni ad ani a nivel admin o comprado enteinde nove - debes recepton .cursor para todo - si peude trabaja rapido en paralrel lanzaon sub agentes pero solo si es seguro que no se pisen».
- L2 (2026-12-28): Aclaraciones: «3. ilimitado se crea un varian automati y si el admin entre a mani en el chat vuenomediante un modal va salir claor habra un boton»; «4. si variante no simplemten van carga cuetna correo y ctronasela nomas son entrega inmednian crareado por un adminintrao»; «el a cread variatne  cada variante es como un stock el a agregar sotck 1x1 cuetna o un codigo». Luego retiró el descuento global («se va ese orecio ni modo») y sumó la billetera («incluilo en esta etapa con cuidad asumido todo no quiero que rompas despues algo»). El resumen previo decía por error que el % restaba; se corrigió antes de escribir S2.
- L3 (2026-12-28): Evidencia. Precios: `price-resolver.ts:56` y consumidores `create-order.ts`, `quote-order.ts`, `repurchase.ts`, `create-manual-order.ts`, `request-prices.ts`, `home-promotions.ts`, `admin/data/home-read.ts`; proveedores `provider-import.ts:166`, `provider-link.ts:124`. Cookie geo escrita en cliente: `geo-currency-sync.tsx:17`. Entrega: `catalog-admin-ops.ts:408,1067,1148`; acciones de `own_stock` ocultas en UI (`admin-product-variants.tsx:479`). Billetera: `wallet_ledger.sql` triggers `forbid_mutation` y `wallet_apply_entry`; escrituras en `confirm-payment.ts`, `binance-sapi-sync.ts`, `refunds.ts`, `approve-refund.ts`, `approve-topup.ts`, `wallet-adjustment.ts`. Producción quedó en `0052` según `odd/tasks/deploy-prod-binance-recarga-catalogo-usd.md`.
- L4 (2026-12-28): Paralelismo solo entre T1 y T2, con superficies separadas y un único dueño de migraciones; las demás tareas comparten archivos de admin, checkout y cuenta y van en fila. Las suites compartidas se corren al juntar cada bloque acoplado. Próximo paso: aprobación del dev.
- L5 (2026-12-28): El dev aprobó con «ok». T3 se integra en T2 y T5 se reparte entre T1 (entrega y stock) y T4 (precios), para que cada bloque quede coherente y verificable por sí solo. T1 y T2 usan bases de test separadas.
- L6 (2026-12-28): T1 hecha (Risk: items 2, 3, 4). RED 14/19 en archivos nuevos; GREEN catálogo 145/145, entrega 141/141, admin focal 150/150. `initialVariant.fulfillmentType` elige el modo. Vincular proveedor queda bloqueado para Cuentas y Códigos. Asserts cambiados por S6 en `admin-catalogo-shopify`, `product-editor-content`, `product-admin-s1-s2-ui` y `product-drawer-editor-ui`: stock inicial NULL, quitar tope permitido, carga de unidades habilitada y selector de modo.
- L7 (2026-12-28): T2 hecha (Risk: items 1, 3, 4). RED observado en 8 casos de migración; tres archivos fallaron en RED solo por módulos ausentes y los tests de contrato de cola, chat y header se escribieron después. GREEN: pagos 356, antifraude 134, cuenta 118, email 123, migraciones. Asserts cambiados por S9: fixtures a columnas USD y montos esperados en USD (`wallet-pay`, `order-payment`, reembolsos, `reject-hold`, recargas, clientes, ajuste, chrome, header, `account-ui`); `wallet-topups-migration` revierte 0053 dentro de su transacción. Límites conocidos: en pedidos históricos BOB un reembolso por líneas puede diferir centavos del débito; cualquier monto positivo convertido tiene piso 0.01.
- L8 (2026-12-28): Verificador independiente de T1 y T2 sin bloqueantes.
- L9 (2026-12-28): Primera corrida de `sdd:verify`: 26 gates verdes (todas las suites) y solo `build` rojo porque `.env.local` apunta a localhost. Se repite con `PLAYNEX_TEST_DB=playnex_wallet_test NEXT_PUBLIC_APP_URL=https://playnexstore.com npm run sdd:verify`, como en las features anteriores; el recibo previo al commit queda atado a este árbol.
- L10 (2026-12-28): Segunda corrida con 26/26 gates verdes sobre tree `43bc52b45c0b296ca911653d324163d7bb9e7c50`. El hook rechazó `data/*.ts` y `tests/**/*.ts` por anchos; se concretan en la cabecera y se repite el recibo. La lectura de T4 pasa a un solo writer por el tope de sesión larga, porque el chat ya se compactó.

```
=== RECIBO SDD ===
tree 43bc52b45c0b296ca911653d324163d7bb9e7c50
head 6ed5b6d988921867b14134a250aac43b50f33360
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

- L11 (2026-12-28): Commit `c025c6d` con recibo válido (tree `03dad5f1995b`). T1 y T2 van juntas y superan las 400 líneas porque comparten archivos de admin, entrega y cuenta; separarlas dejaría un estado intermedio roto.
- L12 (2026-12-28): T4 hecha (Risk: items 1, 2, 3). Migración `0054`: `price_base_mode`, `price_base_usd`, `markup_{bolivia,foreign}_{client,reseller}_pct` y `orders.price_region`. Contrato admin `pricing`; vínculo de proveedor usa `markups`; alta manual exige `priceRegion`. RED (pasan/total): migración 0/9, `price-region` 1/8, `price-region-geo` 1/5, `variant-pricing` 0/8; el test de rollback endureció su expectativa a `INSUFFICIENT_STOCK` después. GREEN: catálogo 154, checkout 212, admin 465, storefront 226, vemper 304, resto de suites afectadas en verde. Verificador independiente sin bloqueantes (31/31 y 4 pruebas propias). Supera 400 líneas porque el cambio de modelo de precios y sus fixtures no admite un estado intermedio coherente.
- L13 (2026-12-28): Decisiones de T4. La migración aborta si un precio vivo no entra en 0–1000 % o si `default_commission_pct` supera 1000. Recompra ahora respeta la sesión. El carrito muestra la cotización del servidor. Antes de producción revisar slots mixtos cuyo derivado quedaría bajo el margen mínimo; un reintento con clave de idempotencia previa al deploy da `IDEMPOTENCY_CONFLICT`.
- L14 (2026-12-28): Asserts cambiados en T4:
  - tests/admin/manual-order.test.ts: reseller total 81.00 -> 90.00 (S4)
  - tests/admin/reseller-pricing.test.ts: reseller unit/total 76.50 -> 90.00, pct 15.00 -> 0.00 (S4)
  - tests/checkout/create-order.test.ts: reseller unit 90->100, pct 10->0, line/subtotal/total 180->200 (S4)
  - tests/storefront/quote-order.test.ts: reseller 626.40/1252.80 -> 696.00/1392.00; fail-closed CONFIG_MISSING without settings -> quote succeeds without reading settings (S4)
  - tests/catalogo/delivery-mode.test.ts: DTO slots.clientUsd -> pricing (S2)
  - tests/admin/catalog-products-list.test.ts: DTO mixed slots and derived provider slots -> pricing DTO (S2)
  - tests/admin/product-editor-content.test.ts: initial variant derived slot fixture -> fixed base; stored slot columns/DTO -> price_base_* (S2)
  - tests/catalogo/admin-catalogo-shopify.test.ts: initial variant derived slot fixture -> fixed base; stored slot columns/DTO -> price_base_* (S2)
  - tests/catalogo/admin-catalog.test.ts: slot columns/DTO/audit on create+update -> base+markups; resellerDiscountPct removed from settings DTO and audit (S2, S4)
  - tests/catalogo/price-resolver.test.ts: derived without margin VARIANT_PRICE_INCOMPLETE -> pays cost (S2 empty % = 0)
  - tests/vemper/provider-import-all.test.ts: same values read from price_base_* (S2)
  - tests/vemper/provider-import.test.ts: four derived slot modes -> price_base_mode derived (S2)
  - tests/vemper/admin-link.test.ts: link/unlink slot reads -> new columns; omitted and cleared margins null -> 0 (S2)
  - tests/admin/product-dedicated-page.test.ts: two slot labels -> four region×role labels, shared with the provider link panel (S2)
  - tests/admin/product-drawer-editor-ui.test.ts: preview source checks -> shared pricing component; payload slots -> pricing; draft without base now rejected (S2)
  - tests/admin/product-admin-s1-s2-ui.test.ts: source checks and initial payload slots -> pricing (S2)
  - tests/catalogo/admin-variant-fields-ui.test.ts: draft and payload slots -> pricing (S2)
- L15 (2026-12-28): T4 en commit `24a3f11` con recibo SDD 26/26 (tree `618a590f67f3`). T6 también va delegada por la sesión larga.
- L16 (2026-12-28): T6 hecha (Risk: item 3). Regla única `src/lib/catalog/buyer-variant.ts` y campo opcional `hideVariant`; `order_items.variant_name` y vistas admin intactos. S8 sin brechas nuevas. RED: 9 fallas por aserción. GREEN: storefront 237, catálogo 154, checkout 212, entrega 141, cuenta 119, email 124, admin 465, páginas 169. Ningún assert existente cambiado. Límite: carritos guardados antes del cambio muestran el nombre hasta volver a agregar la línea.
- L17 (2026-12-28): T6 en commit `075c0b8`, recibo SDD 26/26 (tree `dfee877d7ac7`). Verificador independiente sin bloqueantes (16/16 y 5 pruebas propias). Ensayo en una copia aislada de la BD local: `0054` migró unos 1.750 variantes sin error; `0053` abortó porque el wallet sembrado local no cuadra con su ledger, así que antes de producción hay que comprobar esa conciliación.
- L18 (2026-12-28): Navegador sobre copia aislada de la BD local, 6/6 flujos verdes: alta inmediata con stock y vista previa de los 4 precios, alta manual ilimitada, edición/config/alta manual de pedido, precios por región y rol, compra mixta pagada con billetera y vistas de cuenta y admin. Los jobs de antifraude y entrega se dispararon a mano. Previos, sin tocar: la variante única nace deshabilitada; el modal «Entregar» de `/admin/pedidos` pide datos de cuenta para códigos; `next dev` imprime argumentos de server actions (solo desarrollo).
- L19 (2026-12-29): Mutation (Stryker, `playnex_precios4_test`). Primera corrida completa: catálogo 47,41 % (umbral 100), pagos 94,58 % (90), reembolsos 72,34 % (sin umbral), import de stock 93,39 % (90), dominio de stock 84,72 % (90), storefront 86,40 % (100). Los runners ignoraban los tests nuevos y había huecos reales en `refundAmountUsd`, `amountUsdFromOrder` y `withAccountLabels`. Se sumaron casos a los archivos que esos runners ejecutan y `wallet-usd.unit.test.ts` a `stryker.reembolsos.config.json`. Recorrida con los runners oficiales acotada a las líneas cambiadas: 92 mutantes muertos y 2 vivos equivalentes en `refund-proration.ts:89,108`. Los puntajes globales bajo umbral vienen de código anterior a esta feature (resolución por lote, `order-status-poller.ts`, stock previo). `stryker.checkout` no incluye módulos cambiados.
- L20 (2026-12-29): Veredicto S1–S10 ✅ según verificadores de L8, L12 y L17, navegador L18 y este recibo. S10 cubierta por concurrencia en BD real, reversión, contrato compartido y property tests en `create-order`, `delivery-mode`, `wallet-usd-*`, `variant-pricing` y `price-region`.
- L21 (2026-12-29): T7 en `15fca18`. Como solo toca tests, su recibo `8f49bce892f9` corrió los 6 gates base. Suites afectadas sobre `playnex_precios_test`, exit 0: `test:pagos` 360, `test:admin-suite` 468, `test:catalogo` 155. El último recibo completo, sobre el mismo código de `src` y `db`, es este. `Estado: cerrada`.

```
=== RECIBO SDD ===
tree dfee877d7ac797ff957ead98cc3e68e615173ef8
head 24a3f1123968a9b34436d771ca5270aa61b24a06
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
- L22 (2026-12-29): Se reabre para el merge a `main`: el cierre de L21 se hizo antes de mergear y el orden correcto es merge y después cierre. Specs sin cambios. Deploy en `odd/tasks/deploy-prod-precios-region-billetera-usd.md`.
- L23 (2026-12-29): Mergeada en `main` (`4684015`) y desplegada en producción. Cerrada.
