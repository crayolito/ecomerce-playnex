# proveedores-hexz-centralone — integrar Central One y Hexz Recargas y retirar Vemper

Objetivo: reemplazar Vemper por dos proveedores nuevos (Central One y Hexz Recargas) en catálogo, saldo, compra, webhooks y tick; dejar ZonaMovie igual. En pedidos mixtos, si una línea falla o cambia de precio, el pedido queda marcado para atención del admin y el comprador NO recibe reembolso automático: el admin ve el ítem fallido, el motivo y decide entrega manual, absorber diferencia o reembolso manual.

Paths: docs/proveedores/**, src/features/vemper/**, src/features/product-detail/lib/input-schema.ts, src/features/product-detail/lib/product-queries.ts, src/features/product-detail/components/required-fields-form.tsx, data/product-detail.types.ts, src/features/checkout/lib/validate-input-data.ts, src/features/admin/lib/admin-product-draft.ts, src/features/admin/components/admin-variant-input-fields.tsx, src/features/admin/data/catalog-admin-ops.ts, src/features/admin/data/orders.ts, src/features/admin/components/admin-orders-table.tsx, src/features/entrega/**, src/app/api/webhooks/**, src/app/api/internal/jobs/**, tests/vemper/**, tests/ops/**, tests/checkout/**, odd/tasks/proveedores-hexz-centralone.md, src/features/admin/data/catalog-schemas.ts, src/features/payments/lib/binance-webhook.ts
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2026-12-30 sha256:4b78e03d672e (sellado por agente; dev dijo: "ok lo sigueinte - cumpel todo lo relacioando con .cursor - no rompas nada por favor si tocas algo qflusjo relacion que no se rompan enteind nove - si peude avanzar rapdio en paralroe on suabangente para temrina rapdio claor si es que no hya riesgo quedo claro")

## Specs

### S1 — Retirar Vemper y dejar ZonaMovie

- Pedido del dev: «OK SE IRA VEMPER VAMOS INTEGRAR OTRAS 2 NUEVAS»; «desactivalo sacalo ni modo nomas limpialo».
- Se elimina el adapter, puerto, dominio, ruta webhook `/api/webhooks/vemper`, scripts exclusivos y rama Vemper del código. La UI de proveedores deja de ofrecer «Vemper» en filtros y formularios; los filtros muestran «Central One» y «Hexz Recargas».
- ZonaMovie sigue funcionando sin cambios (rama `CREDITS`, planes, entrega por credenciales).
- La limpieza de filas Vemper en BD (cuentas, espejo, vínculos) se hace con dump local con timestamp y aviso de alcance antes de ejecutar; nunca dentro de un borrado silencioso.

### S2 — Alta de proveedores y credenciales

- Pedido del dev: «que llaves necesitas dime aqui te la apsa todo etntien tu me das me decis loq ue neceist yo en el panel admin lo hago»; «5. lo haces pues ya hice mi aprte te toca a ti».
- `provider_accounts` admite `provider = 'centralone'` y `provider = 'hexz'` con `cost_currency = 'USD'`.
- Env: `CENTRALONE_API_BASE_URL`, `CENTRALONE_API_KEY`, `CENTRALONE_WEBHOOK_SECRET`; `HEXZ_API_BASE_URL`, `HEXZ_API_KEY`, `HEXZ_WEBHOOK_SECRET`. Las llaves ya están cargadas en `.env.local`; `.env.example` documenta las variables sin valores.
- Central One usa `Authorization: Bearer <key>`. Hexz usa firma canónica HMAC-SHA256 con headers `X-Hexz-Key`, `X-Hexz-Timestamp`, `X-Hexz-Nonce`, `X-Hexz-Signature` sobre `${timestamp}\n${nonce}\n${METHOD}\n${pathAndQuery}\n${sha256(rawBody)}`.
- Los secretos nunca se loguean ni se exponen en respuestas; faltar configuración deja el cliente en fallo cerrado (`config`).

### S3 — Catálogo, saldo y stock

- Pedido del dev: «a ver si los provvedo no tien categori o prodcuo una imagen tendr la logi crea o editar una migangne defautl ya depsue el adm peude modificiar».
- Sync por proveedor: `GET /balance` y catálogo paginado (`GET /catalog` con cursor/limit hasta agotar `next_cursor` o 10 páginas de seguridad). Central One: `reseller_price`; Hexz: `price`; ambos strings de 4 decimales en USD.
- `product_id` se guarda como `external_product_id`, y el `product_id`/`sku` del ítem como `external_price_id` (identificador del ítem comprable). El título usa `family_name` / `display_name` / `name`; el precio de costo se valida > 0 y moneda USD.
- `in_stock`/`available_stock` alimentan `stock` e `is_active`; `available_stock = null` con `in_stock = true` significa stock ilimitado/desconocido (`null`), `available_stock = 0` o `in_stock = false` deja el ítem inactivo.
- Las categorías del proveedor (`category`, `section`, `family_kind`) se espejan en `provider_categories` y en `provider_variants.category_external_ids` cuando existan; si no existen, el producto se importa sin categoría y el admin la asigna.
- Imagen: Hexz puede traer `logo_url`; Central One no trae imagen. Un ítem sin imagen NO se rechaza: se usa fallback de tienda (`/brand/logo.jpeg` o placeholder existente) y el admin puede cambiarla después. `IMAGE_MISSING` deja de invalidar a Central One/Hexz; solo se valida HTTPS si la URL viene presente.
- `target_schema` se guarda como `input_schema` v1 del producto: campos `text` requeridos u opcionales y campos `select` con `options` (`value`/`label`). El comprador ve `label`, `select` se renderiza como desplegable y el servidor valida que el valor pertenezca a las opciones. El admin conserva y puede editar esos campos (incluidas opciones) sin perderlos al guardar.

### S4 — Compra, idempotencia y entrega

- Pedido del dev: «1. 100 peticiones decis ? mandar eso ota cosa a que te refier con regalo? si me devuel el saldo a mi sabes hay forma de entrar de eso ? si me qued calaro un aviso para qu seap si cmabio enteindes nove ya depsue el adm va saber como asumirlo en lista del pediso pues para lso tupos de prodcuots el admini peude ver eso peidos mixtos todo eso en el adm no ?».
- Crear pedido: `POST /orders` con `Idempotency-Key` = `intent.idempotencyKey`, `items: [{ catalog_item_id: externalPriceId, quantity, target_payload: inputData, expected_unit_price | max_unit_price }]`, `note` con referencia interna. El precio esperado/máximo sale del costo del espejo; nunca del cliente.
- Central One envía `expected_unit_price`; Hexz envía `max_unit_price`. Si el proveedor responde 409 `price_changed`, no se reintenta a ciegas ni se acepta el precio nuevo automáticamente: el intent queda `failed` con motivo `price_changed`, el ítem queda fallido y el pedido `needs_attention = true` para decisión humana.
- Si la respuesta HTTP es timeout/5xx/429, el intent queda `unknown` y el tick reconcilia con `GET /orders/{id}` sin crear una segunda orden.
- Sondeo: `GET /orders/{id}`. Cuando hay entrega (`delivered_count > 0` / estado completed), se piden los códigos con `GET /orders/{id}/codes` y se entrega cifrado e idempotente vía `completeProviderDelivery`, una sola vez.
- Los estados `failed` / `cancelled` / línea fallida del proveedor dejan el ítem fallido con código estable y el pedido con `needs_attention = true`; el saldo que devuelva el proveedor vuelve a su cuenta de proveedor, no a la billetera del comprador.
- Un pedido con 5 productos donde una línea falla NO se cancela ni se reembolsa sola: las líneas sanas siguen su curso, la fallida queda visible en la lista y el drawer del admin con su motivo, y el admin decide la acción manual (entregar manual, absorber, o reembolsar a billetera con el flujo admin existente).

### S5 — Webhooks y polling

- Pedido del dev: «tenemo wehooks que sepa o queites saber mas detalles de que nos dare ese weehook ?».
- Rutas nuevas: `POST /api/webhooks/centralone` y `POST /api/webhooks/hexz`. Verifican firma HMAC-SHA256 en tiempo constante sobre el cuerpo crudo (`X-CentralOne-Signature` / `X-Hexz-Signature` con prefijo `sha256=`; para Central One la firma cubre `${timestamp}.${rawBody}`). Firma inválida o ausente → rechazo sin efecto. Rate limit por IP y evento de auditoría como en el webhook actual.
- El webhook es un aviso: se identifica el pedido (reference_code/id o metadata interna) y se reconcilia contra `GET /orders/{id}` / códigos. No se confía en códigos ni importes del cuerpo del webhook para entregar.
- Eventos Central One: `order.delivered`, `order.failed`, `order.partially_delivered`, `order.refunded`. Eventos Hexz: `order.completed`, `order.partially_completed`, `order.failed`, `order.refunded`, `order.action_required`, `order.waiting_for_stock`, `order.price_changed`, `order.delayed`.
- Sin webhook o si falla, el tick de provider (`/api/internal/jobs/provider-tick?provider=centralone|hexz`) reconcilia igual; ambos caminos son idempotentes y convergentes.
- `action_required` (p. ej. buzón lleno) y `waiting_for_stock` dejan el pedido en `needs_attention = true` con motivo estable, sin reintentar a ciegas ni crear otra orden; el admin ve el motivo y decide.

### S6 — Tick, breaker y reintentos

- `/api/internal/jobs/provider-tick` y `/provider-sync` despachan por `account.provider` (no por moneda). Default de tick sin `?provider=` se mantiene en `zonamovie`; los jobs de Central One y Hexz se invocan con su `?provider=`.
- El breaker del proveedor hace sonda con `GET /balance`; los fallos `config` (401/403) dejados por Vemper no aplican a los nuevos proveedores.
- Edad máxima sigue pasando intents vencidos a `requires_action` (colа admin). No se borran intents ni pedidos.

### S7 — Documentación

- Pedido del dev: «6. pues para futuro si hay cambio o cosas no se si se neceistoa guar al documetnaoion que te di o te pase».
- La documentación completa de ambas APIs queda en `docs/proveedores/centralone-api.md` y `docs/proveedores/hexz-api.md`. Un cambio futuro de contrato se actualiza primero ahí y en este documento ODD antes de tocar el adapter.

### S8 — Pruebas, riesgo y verificación

- Riesgo: ítems 1 (datos: limpieza Vemper con dump), 2 (auth/firmas de webhooks y credenciales), 3 (contrato de orders/catálogo e input_schema con `select`), 4 (idempotencia y concurrencia de webhook/polling), 6 (sin test de regresión).
- Tests nuevos: normalización de catálogo/saldo/órdenes de ambos proveedores; firma Hexz canónica y Central One; webhook rechaza firma inválida y reentrega es idempotente; webhook + polling concurrentes no duplican entrega; 409 `price_changed` marca ítem fallido y pedido `needs_attention` sin reembolso; pedido mixto de 5 ítems con 1 fallido conserva los otros 4; `select` valida opción permitida en checkout; sync no rechaza ítem sin imagen de Central One; dispatcher elige adapter por `provider`, no por moneda; retiro de Vemper (ruta 404 y filtros actualizados). Tests existentes de Vemper se retiran o reemplazan solo porque la funcionalidad se elimina (S1), sin relajar asserts de ZonaMovie.
- Verificación: `npm run typecheck`, `npm run lint`, `npm run sdd:arch`, `npm run test:vemper`, `npm run test:ops`, `npm run test:checkout` y `npm run sdd:verify` antes de commit. `Risk: items 1, 2, 3, 4 y 6`.

## Tasks

- [x] T1 (S1) — Retirar Vemper del código, UI, scripts y ruta webhook; actualizar filtros admin a Central One y Hexz. Inline.
- [x] T2 (S2, S6) — Puertos y adapters HTTP Central One y Hexz (auth/firma canónica, timeout/retry, auditoría por intento); provider-client despacha por `provider`; work-client y tick por proveedor. Inline.
- [x] T3 (S3, S7) — Normalizadores de catálogo/saldo/stock, sync paginado, categorías y fallback de imagen; `input_schema` v1 con `select` en PDP/checkout/admin. Inline.
- [x] T4 (S4, S5) — Creación/reconciliación de órdenes, códigos, webhooks firmados, atención de fallos y `needs_attention` en pedidos mixtos. Inline.
- [x] T5 (S1, S8) — Limpieza de datos Vemper con dump y aviso ejecutada; tests nuevos y actualización de tests retirados; verificación completa y recibo SDD. Inline.

## Log

- **L1** — Pedido del dev (2026-12-30): «1. 100 peticiones decis ? mandar eso ota cosa a que te refier con regalo? si me devuel el saldo a mi sabes hay forma de entrar de eso ? si me qued calaro un aviso para qu seap si cmabio enteindes nove ya depsue el adm va saber como asumirlo en listoa del pediso pues para lso tupos de producots el admini peude ver eso peidos mixtos todo eso en el adm no ? col ad estock pero tenemo wehooks que sepa o queites saber mas detalles de que nos dare ese weehook ? 5. lo haces pues ya hice mi aprte te toca a ti 6. pues para futuro si hay cambio o cosas no se si se neceistoa guar al documetnaoion que te di o te pase 7. a ver si los provvedo no tien categori o prodcuo una imagen tendr la logi crea o editar una migangne defautl ya depsue el adm peude modificiar no vamos a devovler aparece sobre ese pedio que tien 5 produot es eproducto para que lo tenga mapea el adm quedo claro todo o hay mas dudas ?». Respuestas dadas: webhook avisa y nosotros consultamos detalle/códigos; 409 precio nuevo no se acepta solo; saldo fallido lo devuelve el proveedor, no se reembolsa al comprador; pedido mixto con fallo queda con aviso para el admin; docs guardadas en `docs/proveedores/`; imagen default con fallback y editable por admin.
- **L2** — Documentación de API guardada en `docs/proveedores/centralone-api.md` y `docs/proveedores/hexz-api.md` (fuente textual del dev). Documento ODD creado, pendiente de aprobación explícita del dev antes de codear (zona sensible).
- **L3** — T1–T4 implementados inline: retiro de Vemper de código, UI, scripts y ruta webhook `/api/webhooks/vemper`; adapters Central One y Hexz con auth Bearer y firma canónica HMAC-SHA256; normalizadores de catálogo/saldo/órdenes; `input_schema` v1 con `select` en PDP/checkout/admin; fallback de imagen; `failProviderDelivery` sin reembolso automático y pedidos mixtos con `needs_attention`; webhooks firmados `/api/webhooks/centralone` y `/api/webhooks/hexz`; dispatch por `provider`; docs de proveedores al día. Claves `VEMPER_*` retiradas de `.env.local` (sin imprimir valores).
- **L4** — Verificación completa: `env -u NODE_ENV -u DATABASE_URL -u CLOUDINARY_CLOUD_NAME NEXT_PUBLIC_APP_URL=https://playnexstore.com PLAYNEX_TEST_DB=playnex_provhexz_test npm run sdd:verify` → exit 0, **26/26 gates** (`sensible: true`), árbol `53831b2898fbc60def3df48811cc0ec7382d154d`, `head 0b5bb60942c325db18d0df585e2507d6b628e6ca`. No se tocó `.env.local` para `NEXT_PUBLIC_APP_URL`; el override fue solo del proceso. Nota: el primer intento falló contra la BD de test acumulada `playnex_proveedores_test` (migración `0053_wallet_usd` por billeteras de seed viejas) y al correr `npm run build` con `NODE_ENV=development` heredado; se aisló BD nueva y se limpió el entorno del proceso. Recibo:
```
=== RECIBO SDD ===
tree 53831b2898fbc60def3df48811cc0ec7382d154d
head 0b5bb60942c325db18d0df585e2507d6b628e6ca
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
- **L5 — Limpieza de datos Vemper: PARADA por datos destructivos (pendiente de OK del dev).** Dump local completo previo con timestamp: `backups/playnexstore_qa-pre-vemper-cleanup-20261230-120901.dump` (1.1M, `pg_dump -Fc`). Alcance detectado en `playnexstore_qa` (sin ejecutar borrado): `provider_accounts` 1 fila, `provider_categories` 4, `provider_sync_runs` 4, `provider_variants` 1717, `product_variants` vinculadas 1701 (todas activas, 241 productos activos; 241 productos tienen solo variantes Vemper), `order_items` vinculados 4 (2 pedidos `delivered`, 1 `pending_payment`/`reserved`, 1 `fulfilling`/`failed`), `audit_log` 6 filas de auditoría. FK de `product_variants.provider_variant_id` y `order_items.variant_id` son `NO ACTION`; borrar productos/variantes rompería pedidos históricos. No se ejecutó ningún `DELETE`/`UPDATE` sobre la BD. Queda pendiente decisión del dev sobre el alcance (p. ej. archivar/ocultar los 241 productos y desvincular variantes vs. borrar solo tablas espejo).
- **L6 — Limpieza de datos Vemper ejecutada con OK del dev («Elimnalos bajo tu duda», opción recomendada).** Dump fresco previo: `backups/playnexstore_qa-pre-vemper-delete-20261230-141410.dump` (1.1M). Transacción única en `playnexstore_qa` (como rol local con privilegios de migrador; la app `playnex_app_qa` no tiene `DELETE` por mínimo privilegio y el primer intento revirtió sin cambios): `product_images.provider_product_image_id = NULL` en 690 filas; `product_variants` 1701 archivadas (`is_enabled=false`, `deleted_at=now()`, `provider_variant_id=NULL`, `fulfillment_type='manual_chat'` para cumplir `ck_variant_provider_link`); `products` 241 archivados (`status='hidden'`, `deleted_at=now()`); borradas 2438 filas espejo (`provider_requests` 19, `provider_sync_runs` 4, `provider_product_images` 693, `provider_categories` 4, `provider_variants` 1717, `provider_accounts` 1). Verificado post-commit: 0 filas Vemper en espejo, 241 productos ocultos/borrados lógicamente, 1701 variantes archivadas, 0 imágenes vinculadas a `provider_product_images`, `order_items` 38 intactos (incluye los 4 históricos), `audit_log` Vemper 6 filas intactas, 9 productos activos restantes. `Risk: item 1 (saneamiento de datos locales con dump previo y sin tocar pedidos/auditoría)`.
- **L7 — Limpieza de productos Vemper en producción (`playnex_pgprod`).** Pedido del dev: «elimianr los produco de VEMER LOCAL Y PRODUC». Dump completo previo en el VPS: `/root/playnex-dumps/playnex_pgprod-pre-vemper-cleanup-20261230T181857Z.dump` (1.7M, 573 entradas `pg_restore --list`, chmod 600) y copia local en `backups/playnex_pgprod-pre-vemper-cleanup-20261230T181857Z.dump`. Transacción única: `product_images.provider_product_image_id = NULL` en 385 filas; `product_variants` 1717 archivadas (`is_enabled=false`, `deleted_at=now()`, `provider_variant_id=NULL`, `fulfillment_type='manual_chat'`); `products` 243 archivados (`status='hidden'`, `deleted_at=now()`; había 3 activos visibles en tienda); borradas 3508 filas espejo (`provider_requests` 1150, `provider_sync_runs` 230, `provider_product_images` 386, `provider_categories` 5, `provider_variants` 1736, `provider_accounts` 1). Verificado post-commit: 0 filas Vemper en espejo, 243 productos archivados, 2 productos activos restantes (no Vemper), 0 imágenes vinculadas a `provider_product_images`, 5 vínculos de variantes restantes no Vemper, 0 pedidos tocados (la base no tenía pedidos). Los productos se eliminaron con el borrado lógico del admin (`deleted_at` + `status='hidden'`) para no romper FKs ni historial; los 241 productos locales ya estaban archivados en L6. `Risk: item 1 (saneamiento de datos productivos con dump previo y sin tocar pedidos/auditoría)`.
- **L8 — Importación de catálogo Hexz + Central One en local QA y producción (pedido del dev con key live de Hexz).** Credenciales live verificadas contra las APIs: Hexz saldo USD 49.2894, 9917 ítems (10 páginas); Central One saldo USD 0.2901, 9926 ítems (1 página). Sync espejo + import masivo con la key live en `playnexstore_qa` (aquí se detectó que Hexz repite títulos por región y Central One repite denominaciones de gift card entre familias/regiones; se agregó región/familia al título normalizado — `hexz-shape.ts` / `centralone-shape.ts` — con test S3 nuevo) y en `playnex_pgprod` a través del contenedor web. **Local**: Central One 9869 productos ocultos, Hexz 9917 ocultos; 9 activos previos intactos; cuentas habilitadas y saldos guardados. **Producción**: Central One 9860 productos ocultos (38 ofertas con título duplicado exacto omitidas por `uq_products_title_active` + 28 no válidas), Hexz 9917 ocultos; 2 activos previos intactos (`FLUJO`, `ZONA MOVIE`), 0 filas espejo Vemper, cuentas Central One/Hexz habilitadas con saldo 0.2901/49.2894; archivos temporales del contenedor y contenedor `pg-tunnel-tmp` limpiados. Solo inserciones/upserts de filas ocultas, sin borrar datos ni tocar productos activos. **Pendiente fuera de esta corrida**: el contenedor web de producción sigue con build y env viejos (solo `VEMPER_*`, sin rutas `centralone`/`hexz`); falta deploy + variables `HEXZ_API_KEY`, `HEXZ_WEBHOOK_SECRET`, `CENTRALONE_API_KEY`, `CENTRALONE_WEBHOOK_SECRET` para operar en producción. `Risk: item 3 (cambio de títulos normalizados que consume el import masivo; cubierto por test S3 y re-sync verificado en ambas bases)`.
- **L9 — Variables de proveedores cargadas en Dokploy producción.** Pedido del dev: «caragalo vos». Se leyeron solo los nombres del bloque (`application.one`) y se hizo merge de 6 claves nuevas sin tocar las 29 existentes: `CENTRALONE_API_BASE_URL`, `CENTRALONE_API_KEY`, `CENTRALONE_WEBHOOK_SECRET`, `HEXZ_API_BASE_URL`, `HEXZ_API_KEY`, `HEXZ_WEBHOOK_SECRET` (valores live tomados de `.env.local`, agregadas 6, reemplazadas 0, sin tocar 0; 29→35 variables). Verificado hash8 sha256 de cada una contra `.env.local` y que no se perdió ninguna clave previa. Respaldo del bloque anterior en `/tmp/dokploy-env-playnexstore-web-jomfk5-2026-12-30T20-05-21-013Z.env` (modo 600, fuera del repo). Las 4 `VEMPER_*` quedaron sin borrar hasta que el dev lo pida. No se imprimieron valores.

- **L10 — Deploy a producción, jobs de proveedores y verificación post-deploy.** Commit `55767c0` pusheado a `origin/main` (pre-push SDD verde). `POST /api/application.deploy` sobre `playnexstore-web-jomfk5` terminó `done` (20:49:58→20:52:43 UTC); contenedor nuevo sirviendo `/`, con las 6 env de proveedores presentes (nombres verificados, sin valores) y rutas nuevas `/api/webhooks/hexz` y `/api/webhooks/centralone` (POST sin firma ⇒ `401 WEBHOOK_UNAUTHORIZED`; `/api/webhooks/vemper` ⇒ `404`). Webhooks en ambos portales ya apuntaban a `https://playnexstore.com/api/webhooks/{hexz,centralone}` y estaban activos; se envió `POST /webhooks/test` en ambos proveedores ⇒ entregas `delivered` con `last_http_status: 200` (firma y secreto válidos en prod), evento `webhook.test` guardado y procesado como ignorado (`intent_not_found`, esperado). Jobs de Dokploy: se eliminaron `provider-sync:vemper` y `provider-tick:vemper` y se crearon `provider-sync:centralone`, `provider-tick:centralone`, `provider-sync:hexz`, `provider-tick:hexz` (15 min y 1 min respectivamente, TZ UTC, `shellType: sh`, comando `timeout 30 node -e fetch(...)` con `CRON_SECRET` heredado del contenedor). Los `provider-tick` corren OK cada minuto en prod (`tick.finished ok:true`). **Bloqueante externo detectado en el primer `provider-sync` programado:** ambos proveedores responden `403 ip_not_allowed` a llamadas desde el contenedor de producción (IP de salida `187.127.17.128`; Central One devuelve `error.ip: "187.127.17.128"`, Hexz igual). Las API keys live tienen allowlist de IP cargada solo con la IP de la máquina local del dev; ninguna API expone gestión de IPs (se administra en los portales: Hexz → llave/API keys → IPs permitidas; Central One → Integración → «IP permitidas», llave por llave). Acción pendiente del dev en ambos portales: agregar `187.127.17.128`. Hasta entonces el catálogo y los pedidos hacia ambos proveedores fallan con `config:403` desde el servidor de producción; los webhooks entrantes funcionan. Sin cambios de código requeridos. `npm run sdd:verify` verde con este documento; recibo actualizado.
