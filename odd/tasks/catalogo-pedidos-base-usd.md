# catalogo-pedidos-base-usd — catálogo, pedidos, pagos, reembolsos y antifraude con base USD (etapa B)

Objetivo: hacer de **USD la moneda base** del catálogo, pedidos, pagos, reembolsos y antifraude de pedidos: el precio de venta se carga/deriva en USD (lo que cobran los proveedores), el precio en Bs se calcula con la tasa del admin como vista, los pedidos nuevos se cobran siempre en USD y la billetera sigue en Bs pagando pedidos USD con la tasa congelada del pedido.

Paths: src/features/product-detail/**, src/features/admin/**, src/features/checkout/**, src/features/payments/**, src/features/antifraud/**, src/features/cart-view/**, src/features/shop-home/**, src/features/category-listing/**, src/features/cuenta/**, src/features/order-confirmation/**, src/lib/currency/**, src/lib/account/**, src/app/(shop)/**, src/app/(admin)/**, src/app/(cuenta)/**, src/app/api/orders/**, db/migrations/**, db/schema.sql, .cursor/skills/database/schema/**, tests/admin/**, tests/antifraud/**, tests/catalogo/**, tests/checkout/**, tests/cuenta/**, tests/ops/**, tests/pagos/**, tests/paginas/**, tests/storefront/**, tests/unit/**, odd/tasks/catalogo-pedidos-base-usd.md
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-23 sha256:95a0d07a4143 (sellado por agente; dev dijo: "podemo continnuar con esto ? go")

## Specs

### S1 — Alcance (etapa B), pedido textual y fuera de alcance

- Pedido textual del dev en este chat: «espera oeh quieero sabes lo siguiente fase 2 de los produto la fase 1 esta nove ?»; decisión posterior en este chat: «Primero hacé el commit de la etapa A y después planificamos la etapa B (solo spec, sin código)».
- Antecedente cerrado: `odd/tasks/recarga-billetera-binance.md` (etapa A, cerrada, commits `9a0c821` y `0bbc062`). Su S1/S2/S11 declaran que la etapa B se documenta aparte y que en A no se tocaron precios ni la moneda base de pedidos.
- Decisiones del dev ya tomadas en la definición previa (verbatim): «un pedido en USD ? COMO ASI NO DEBE perjudicas en las comparas acutalemten si tenemo la tasa se debe ponder cambiar BOB USD al final todo se cobra en USD enteindei nove? solo que el cleinte ve BOB quedo claro ? por eos carga en los producto todo eos pero siempre se va a comraor en USD dolars teuienas mas dudas cone sto ?»; «recarags compras todo deberi estar de esa froma por que lo que viene de apiv empre es dolare snove ?»; «si el clineten es Bob las recarqs los precios en BOB esta bien que lo veo al final se le cobra su equivalente en doalres enteinde nove ?»; «en Bolivia solo tenemos Binace habilitado para cobrar compras y recargas si en un futuro hay QR Bolivia lo que esta en dolares se conveirnin a Bolvia el QR sera ese equovalAEN COMO TE DIEJ ES su equivalemten»; «3. tu recoemdani por favor el saldo deberi como te dije todo USD ya visualmente es BOB con loq ue se confiura en el admininistro enteidne no deberia afectarnos»; «2. si esta biben como lo dijiste es lo que mas recominedo ojo con und ato se puede comprar con billtera igual productao quedo claro ?»; «Ok dale A al finilcar eat chat que lo vaya a matar me avisa sla etapat B».
- **Esta etapa (B) incluye:** precios de variantes con base USD (el precio en Bs pasa a ser equivalente calculado con la tasa); pedidos nuevos siempre en USD (el cliente ve Bs o USD según su preferencia/región, pero el pedido se cobra en USD); pagos Binance SAPI y billetera sobre pedidos USD; reembolsos de pedidos nuevos en USD; antifraude de pedidos con umbrales en USD; vistas admin coherentes.
- **Decisiones de la etapa A que rigen B:** los pedidos nuevos se cobran en USD y el cliente ve Bs como vista; la billetera **sigue guardada en Bs** (`wallets`/`wallet_ledger` append-only, sin migrar de moneda) y paga pedidos USD descontando `payments.amount_bob` con la tasa congelada del pedido (ya implementado en A, sin cambios de contrato); recargas (`wallet_topups`) y su antifraude fijo siguen en Bs (la recarga ya cotiza USDT/USD).
- **Fuera de alcance / deuda declarada:** migrar saldo y `wallet_ledger` a USD (feature aparte de alto riesgo si el dev la pide; no se hace acá); retiro o transferencia de saldo; nuevo riel QR Bolivia (gancho futuro: si existe, cobrará el equivalente en Bs del pedido USD; no se implementa ahora); reescritura de pedidos, pagos, reembolsos o movimientos históricos en BOB (se conservan con su moneda original); correos nuevos; panel admin para editar límites fijos de recarga.
- **Decisiones propuestas a confirmar al aprobar `## Specs`:**
  1. Sin override manual de precio en Bs: el precio en Bs se calcula siempre desde el precio USD (no se edita una segunda casilla Bs). Por defecto no se implementa en v1.
  2. Regla única de redondeo a Bs: half-up a 2 decimales con la función existente `bobEquivalentFromUsd` (la misma de `payments.amount_bob`), de modo que el precio visto en Bs coincida con el equivalente que debita la billetera. `store_settings.price_rounding_step` queda legado para precios BOB legados y no se aplica a la vista Bs derivada de USD.
  3. Variantes existentes sin slot USD completo: fail-closed (`VARIANT_PRICE_INCOMPLETE`), sin inventar precio ni convertir automáticamente el BOB legado; el admin carga el precio USD (se informa/listado en admin).
  4. Umbrales de antifraude de pedidos: pasan a columnas USD y se backfillean desde las columnas BOB vigentes con la última tasa publicada (half-up a centavos), dejando las columnas BOB como legado; el admin revisa los valores en USD.
  5. `qr_bob` no se ofrece para pedidos nuevos; solo queda para pedidos BOB históricos pendientes y para el futuro riel QR BOLIVIA.

### S2 — Precios de variantes con base USD (catálogo y admin)

- **Fuente única de precio de venta:** los slots USD existentes de `product_variants` (`price_client_usd_*` para audiencia cliente y `price_reseller_usd_*` para revendedor), con sus modos actuales: `manual` (monto USD) o `derived` (costo USD + margen, redondeo a centavos `round(..., 2)` como hoy). Los slots BOB (`price_*_bob_*`) dejan de ser fuente y dejan de escribirse desde el admin; no se leen para precios nuevos. Columnas BOB y `product_variants.list_price` (legado NOT NULL) se conservan sin `DROP`; `list_price` se sigue completando como legado (`0` si no aplica) y el resolvedor no lo lee.
- **Admin (alta/edición de variante):** la UI muestra solo el precio de venta en USD por audiencia (manual o por margen con costo USD) y una vista previa en vivo del precio en Bs calculado con la tasa USD→BOB vigente y la regla de S2; si falta tasa, muestra aviso sin inventar cifra (no impide guardar el precio USD). El `slots` del payload de variante acepta solo `clientUsd`/`resellerUsd` (allowlist server-side; un intento de enviar/editar precios BOB se rechaza con `VALIDATION_FAILED`, nunca body entero a columnas). El DTO admin de variante se actualiza al contrato USD (slots USD + preview Bs); tests declarados que listan los 4 slots se actualizan. La importación de proveedor sigue creando los slots USD `derived` con costo USD y margen (ya lo hace hoy); no requiere BOB.
- **Vista en Bs (storefront):** cuando la moneda de visualización es BOB, el servidor resuelve el precio de venta USD y calcula el equivalente BOB con la tasa vigente, aritmética exacta (`BigInt`/strings o `numeric` SQL, nunca float). Redondeo half-up a 2 decimales con la función existente `bobEquivalentFromUsd` (propuesta 2 de S1). Sin tasa vigente ⇒ la vista Bs falla cerrado con el código existente de falta de tasa, sin inventar precio. El descuento de revendedor se aplica sobre el precio USD y la vista Bs se calcula sobre el precio USD ya descontado.
- **Resolución de precio:** `resolveUnitPrice`/`quoteOrder`/`createOrder` aceptan moneda de salida USD o BOB; para BOB calculan desde el precio USD base (no desde columnas BOB legadas) y devuelven `currency: "BOB"` con el importe equivalente, manteniendo el contrato actual de `ResolvedUnitPrice`/`QuoteResult`/`CreateOrderResult`. `fxRateUsed` informa la tasa usada para la vista Bs.
- **Regla de piso de costo y margen mínimo:** se evalúan sobre el costo USD y el precio USD (sin conversión), con la misma semántica actual (`assertNotBelowCost`/`assertMarginNotAtRisk`). Un precio manual en USD bajo costo o margen mínimo sigue el comportamiento actual (aviso/bloqueo admin y guardas existentes), sin cambiar reglas.

### S3 — Pedidos nuevos siempre en USD

- `createOrder` y `createManualOrder` crean pedidos con `orders.currency = 'USD'` para toda compra nueva (storefront y alta manual admin), sin importar la moneda de visualización del cliente ni la geográfica. `orders.currency = 'BOB'` queda solo para pedidos históricos existentes; no se migran ni se reescriben.
- El `total`/`subtotal`/`discount_total`/`unit_price`/`line_total` del pedido nuevo se guardan en USD (precio USD del catálogo, descuento de revendedor aplicado en USD). `fx_rate_to_bob` sigue congelando la tasa USD→BOB vigente al crear el pedido (obligatoria, fail-closed si falta). Vista del cliente: si su moneda efectiva es BOB, la UI muestra el equivalente en Bs calculado en el servidor con `fx_rate_to_bob` del pedido; si es USD, muestra USD. La vista Bs nunca es fuente de precio ni de cobro.
- La moneda efectiva del cliente (cookie/geo/admin) sigue existiendo **solo como preferencia de visualización** (catálogo, carrito, checkout, pedido). No cambia `orders.currency` ni el riel de cobro. El checkout permite pagar pedidos USD con los métodos habilitados de USD (`binance_pay`, `wallet`); la matriz `method-matrix.ts` se mantiene: para crear un pedido nuevo siempre se valida contra rieles USD (`binance_pay` o `wallet` habilitados); `qr_bob` queda reservado a pedidos BOB históricos pendientes. Si no hay riel USD habilitado, `createOrder` rechaza fail-closed con el código existente (`PAYMENT_METHOD_DISABLED`), sin crear fila.
- El hash de idempotencia de `createOrder` se mantiene sobre líneas + moneda de cobro (USD) + método + comprador; la vista Bs del cliente no participa del hash de dinero.
- El alta manual admin (`createManualOrder`) sigue aceptando `currency` en su contrato de entrada por compatibilidad, pero para pedidos nuevos fuerza USD (o rechaza `currency: 'BOB'` con `VALIDATION_FAILED`; propuesta a confirmar: rechazar explícitamente `BOB`). 
- `quoteOrder` devuelve el equivalente en Bs cuando la vista es BOB; en checkout USD el total cotizado es USD. Los importes mostrados en carrito/checkout/confirmación se derivan del precio USD y la tasa vigente (o congelada del pedido) en servidor; el cliente nunca envía precios ni tasa.

### S4 — Pagos, billetera y reembolsos sobre pedidos USD

- **Binance SAPI (`binance_pay`):** sin cambios de flujo ni de contrato; opera sobre pedidos USD como hoy (monto único de 5 decimales sobre `orders.total`, código, verificación SAPI, 15 min, sync). `payments.amount_bob` sigue siendo el equivalente BOB con la tasa congelada del pedido (`bobEquivalentFromUsd`).
- **Billetera (`wallet`):** sin cambios de contrato, ya habilitada en A para pedidos USD con débito en Bs por `payments.amount_bob` con la tasa congelada del pedido, lock de wallet y saldo suficiente. En B aplica a todos los pedidos nuevos (que ya son USD). La billetera sigue en Bs; el cliente ve su saldo en Bs.
- **Reembolsos:** los reembolsos de pedidos nuevos (USD) se registran en el ledger de billetera en Bs usando el equivalente BOB con la tasa congelada del pedido (`orders.fx_rate_to_bob`), sin cambiar el esquema `refunds.amount_bob` (legado/BOB). Si el pedido es histórico BOB, se mantiene como hoy. Se conserva la idempotencia y atomía actuales de `createRefund`/`refund-state`.
- **Pedidos históricos BOB:** siguen pagándose, reembolsándose y mostrándose en BOB con el flujo actual. No se convierten.

### S5 — Antifraude de pedidos con umbrales en USD

- `fraud_settings` suma columnas `high_value_threshold_usd` y `manual_review_threshold_usd` (`numeric(14,2)`), backfilleadas en la migración desde las columnas `*_bob` vigentes usando la última tasa USD→BOB publicada (equivalente USD con half-up a centavos; si no hay tasa, quedan `NULL` y el antifraude de pedidos queda fail-closed como hoy cuando faltan umbrales). Las columnas `*_bob` quedan como legado de lectura solo para pedidos históricos BOB.
- La evaluación de antifraude de pedidos nuevos compara el total USD del pedido contra los umbrales USD (`high_value_threshold_usd`, `manual_review_threshold_usd`); los pedidos históricos BOB comparan contra `*_bob`. El monto de referencia en BOB para puntajes/scores que hoy usan `amount_bob` (`bobEquivalentFromUsd(total USD, fx congelado)`) se conserva, sin romper la cadena de decisión existente (`normal`/`delay`/hold/revisión).
- Admin de antifraude: la configuración muestra y edita los umbrales en USD (columnas nuevas) con validación de bandas existente; los campos BOB quedan visibles como legado o solo lectura (propuesta a confirmar: ocultos en UI, sin borrar). `AUTHZ_MATRIX`/allowlist del admin se amplían con los campos nuevos; tests declarados de settings/UI se actualizan.
- La cola de revisión (`readFraudQueue`/`listFraudQueueAction` y la UI `/admin/configuracion/antifraude`) muestra pedidos con su moneda real (`USD` en nuevos, `BOB` en históricos) y el total en la moneda del pedido; sin sumar monedas distintas.
- Reglas de recarga (`wallet_topups`, `evaluateTopupRisk`, límites fijos en Bs) no cambian en B; sus umbrales siguen en Bs y sus motivos de revisión se mantienen.
- Eventos de seguridad y logs de fraude no cambian de contrato; sanitizados como hoy.

### S6 — Admin y contratos (resumen de cambios de contrato)

- DTO admin de variante: slots pasan a `{ clientUsd, resellerUsd }` (más preview Bs en vivo si el admin lee tasa); se actualizan `catalog-admin-ops.ts`, `admin-product-draft.ts` y `admin-product-variants.tsx`; tests que asertan `clientBob`/`resellerBob` o payloads de 4 slots se actualizan (cambio declarado).
- `ProductRowDTO`/`VariantRowDTO` y `order-read`/`order-detail` mantienen la moneda del pedido y del precio visto; nuevas lecturas de vista Bs usan el mismo `StoreCurrency` de visualización.
- No se renombran campos que viajan en request/response de pedidos/pagos sin actualizar el contrato y sus tests; cualquier cambio de nombre de campo es alto riesgo y se declara en la tarea.
- `sdd.paths.json` ya cubre las zonas sensibles tocadas; no se cambia la configuración.

### S7 — Migración, datos y compatibilidad

- Migración nueva numerada (siguiente a `0051`) con: columnas USD de `fraud_settings` + backfill desde tasa vigente; backfill/rollback seguro; sin `DROP`/`TRUNCATE` de columnas ni datos de negocio. Las columnas BOB de `product_variants` y `store_settings.price_rounding_step` se conservan. Regenerar `db/schema.sql` e índice de esquema (`schema-index`) sin editar el dump a mano; actualizar `.cursor/skills/database/schema/**`.
- Antes de aplicar en producción: dump de las tablas afectadas con timestamp y aviso al dev (regla de datos destructivos); la migración debe ser reversible (`down` seguro) y sin cascade sobre datos de negocio.
- Los registros históricos (`orders`, `payments`, `refunds`, `order_items`, `wallet_ledger`, `wallet_topups`) conservan su moneda/valores originales; ninguna vista ni cobro nuevo recalcula un pedido histórico en otra moneda.

### S8 — Pruebas, regresión y riesgo

- Tests nuevos/actualizados por spec en `tests/catalogo/`, `tests/admin/`, `tests/checkout/`, `tests/pagos/`, `tests/antifraud/`, `tests/storefront/`, `tests/paginas/`, `tests/unit/`:
  - S2: precio USD deriva/calcula vista Bs con `bobEquivalentFromUsd`, sin tasa ⇒ fail-closed, reseller descuenta USD y luego vista Bs, admin rechaza slots BOB y muestra preview, proveedor import sin BOB.
  - S3: `createOrder`/alta manual siempre `currency='USD'`, `fx_rate_to_bob` congelado, vista Bs solo lectura, riel USD fail-closed sin método USD, contrato `QuoteResult`/`CreateOrderResult`.
  - S4: billetera paga pedido USD (regresión), reembolso USD registra Bs con tasa congelada, Binance SAPI sobre pedido USD (regresión), pedido histórico BOB intacto.
  - S5: antifraude usa umbrales USD en pedidos nuevos, pedidos BOB históricos usan umbrales BOB, backfill de umbrales, cola de revisión con monedas.
  - S7: migración up/down, backfill y grants (si hay columnas nuevas), schema-index al día.
- Segundo eje (camino crítico dinero): concurrencia de `createOrder`/idempotencia repetida (1 efecto), dependencia del tiempo (tasa congelada/expiración con reloj inyectable donde aplique), invariante de dinero (redondeo half-up y equivalencia Bs = `payments.amount_bob`; property-based del conversor) y contract tests del mismo artefacto de contrato para los DTOs tocados. Declarar la ausencia de cualquier señal.
- `Risk: item 1` (migración con columnas/backfill de umbrales y esquema), `Risk: item 2` (autorización admin de configuración de umbrales y validación en frontera de payloads), `Risk: item 3` (contratos compartidos: DTO admin de variante, `createOrder`/`createManualOrder` currency USD, antifraude settings/cola, `PaymentView`/`QuoteResult`), `Risk: item 4` (concurrencia/idempotencia de dinero y tasas congeladas), `Risk: item 6` (regresión de pedidos/pagos/reembolsos históricos). Verificación independiente read-only al cerrar (skill `verificacion`) y `npm run sdd:verify` completo.
- Tamaño: **grande** (migración, backend de precios/pedidos/antifraude, admin y UI, suite amplia). Zona sensible (`sdd.paths.json`: precios, pagos, checkout, admin, db, api). Documento aprobado antes de codear.

## Tasks

- [x] T1 — S2, S7 — Migración de umbrales USD de `fraud_settings` (columnas nuevas, backfill desde tasa vigente, `down` seguro, sin DROP de columnas BOB), regenerar `db/schema.sql` e índice de esquema, tests de migración/grants. Rollback: `dbmate down` + revertir commit (con dump/aviso previo en prod). Sin borrado de datos.
- [x] T2 — S2 — Resolución de precio con base USD y vista Bs: `price-resolver`/`price-batch-sql`/`quote-order`/`create-order` resuelven siempre desde slots USD (`clientUsd`/`resellerUsd`) y para vista BOB aplican `bobEquivalentFromUsd` con la tasa vigente; fail-closed sin tasa o slot USD incompleto; descuento revendedor en USD; tests unitarios y de integración (half-up, sin float, moneda de salida). Rollback: revertir commit (vuelve la lectura BOB actual).
- [x] T3 — S2, S6 — Admin de variantes con base USD: DTO y payload de variante solo slots USD (allowlist; rechazo `VALIDATION_FAILED` de slots BOB), UI de variante con precio USD y vista previa Bs en vivo, tests admin/UI actualizados (4 slots → USD + preview); import de proveedor sin cambios funcionales con test de regresión. Rollback: revertir commit (UI vuelve a slots legados; los precios USD ya cargados se conservan).
- [x] T4 — S3, S4 — Pedidos nuevos siempre USD: `createOrder` y `createManualOrder` con `currency='USD'` (rechazo de BOB nuevo con `VALIDATION_FAILED`), riel USD fail-closed, `fx_rate_to_bob` congelado, vista Bs en servidor para cliente BOB en carrito/checkout/confirmación/cuenta; tests de checkout, storefront, pagos y alta manual; regresión de Binance SAPI y billetera sobre pedido USD; reembolsos USD→Bs con tasa congelada. Rollback: revertir commit (los pedidos ya creados en USD siguen siendo válidos).
- [x] T5 — S5, S6 — Antifraude de pedidos en USD: evaluación con umbrales USD para pedidos nuevos y BOB para históricos, admin settings en USD (DTO/allowlist/authz/tests actualizados), cola de revisión con moneda real; tests antifraude/admin/pipeline. Rollback: revertir commit (columnas USD quedan con backfill pero sin uso; los umbrales BOB siguen legados).
- [x] T6 — S7, S8 — Integración, migración local, `npm run sdd:verify` completo, verificación independiente read-only (alto riesgo) con veredicto por S#; documentar recibo, observaciones y deuda `[NO VERIFICADO]` en `## Log`; proponer al dev las decisiones de S1 y de `createManualOrder` antes de aprobar. Rollback: no aplica.

## Log

- L1 (2026-12-23): Cierre de etapa A confirmado al dev (`9a0c821` implementación + `0bbc062` cierre ODD). Dev eligió: «Primero hacé el commit de la etapa A y después planificamos la etapa B (solo spec, sin código)». Se crea este documento ODD (solo planificación, sin código ni cambios de esquema) con S1–S8 y T1–T6. `## Specs` queda pendiente de aprobación explícita del dev (`sdd-gate approve`); decisiones propuestas a confirmar al aprobar (S1): sin override Bs, half-up `bobEquivalentFromUsd` como regla única, variantes sin USD fail-closed, backfill de umbrales USD desde tasa vigente, `qr_bob` no se ofrece para pedidos nuevos, `createManualOrder` rechaza `currency: 'BOB'` para nuevos. Deuda declarada: saldo/ledger a USD y QR Bolivia quedan fuera de esta etapa.
- L2 (2026-12-23): Etapa B implementada y cerrada. Se completaron T1–T6: migración 0052 con umbrales USD + backfill y down seguro; precios resueltos desde slots USD con vista Bs por `bobEquivalentFromUsd`; admin de variantes solo USD con preview Bs; pedidos nuevos siempre USD con vista Bs por `fx_rate_to_bob`; antifraude con umbrales USD para pedidos nuevos y BOB para históricos; reembolsos y alta manual alineados. Bloqueantes de la verificación independiente resueltos: B1 (`toCheckoutPaymentMethods` fuerza riel USD y excluye `qr_bob`), B2 (tests USD vs BOB histórico en dominio, assess-order y BD real), B3 (property-based test de `bobEquivalentFromUsd` con 300 casos, half-up exacto y monotonicidad). Fix incidental exigido por el gate: `readTopCustomers` ordenaba por el alias text `total`; ahora ordena por `grouped.total` numérico (`src/features/admin/data/metrics.ts:165`). Verificación independiente read-only: sin bloqueantes, veredicto OK por S1–S8. Recibo SDD verde (26/26 gates exit 0) sobre el árbol de código `8c328ed03f6588a1fc5b3862e0c0e69e8845204d` (commit `d96b0de`); recibo de cierre docs-only regenerado en `.sdd/receipt.json`. Corrido con `env -u NODE_ENV NEXT_PUBLIC_APP_URL=https://playnexstore.com PLAYNEX_TEST_DB=playnex_etapab_test npm run sdd:verify` porque el shell tenía `NODE_ENV=development`, `NEXT_PUBLIC_APP_URL` local y la base compartida `playnex_test` estaba desincronizada (faltaba `messages_kind_check`, grant DELETE de `playnex_app_qa` y tenía 20 `content_pages` residuales). Deuda/observación [NO VERIFICADO]: si la 0052 corre sin tasa vigente y `fraud_settings.enabled=true`, la constraint `ck_fraud_enable_thresholds` queda `NOT VALID` con umbrales USD nulos; no se probó esa ventana operativa en producción (mitigado por freeze FX fail-closed de `createOrder` y validación del admin). No se ejecutó migración sobre QA/prod ni deploy.

  ```
  === RECIBO SDD ===
  tree 8c328ed03f6588a1fc5b3862e0c0e69e8845204d
  head 0bbc062e8483ba7dc22438bde2a1b4cbe36586ec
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
  ==================
  ```

- L3 (2026-12-23): Merge a `main` en `3af9dab` junto con `binance-sapi-cobro-unico` y `recarga-billetera-binance` (`git merge --no-ff --no-commit feat/catalogo-pedidos-base-usd`); documento reabierto durante el merge para el gate y cerrado en `main` en el commit docs-only siguiente. `npm run sdd:verify` → exit 0, 25/25 gates (`sensible: true`), recibo `tree 99cd465f2808`, `head cc64a15`. Push y deploy a producción pendientes.

