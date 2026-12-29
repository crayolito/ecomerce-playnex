# SCHEMA-NOTES — Snapshot final del esquema (`db/schema.sql`)

> Generado 2026-12-10 en el worktree `playnex-schema` (rama `chore/schema-snapshot`, base 74e5a06).
> Fuente: migraciones `0001`–`0007` de main aplicadas con `scripts/pg-test-bootstrap.mjs`
> (guardas de DSN + `--no-dump-schema`, no toca el kit) a base vacía `playnex_schema_src_test`
> (PG 18.7, contenedor único `playnex-pg-test` :5433, `cluster_name=playnex-local-test`).
> Volcado con `pg_dump --schema-only --no-owner --no-privileges` vía `dbmate dump`.
> El bloque final `INSERT INTO schema_migrations` (versiones `0001`–`0007`) se agrega a mano:
> `--schema-only` no vuelca data. Regeneración canónica: `dbmate dump` en LOCAL
> (`schema_file` de `.dbmate.yml` → `db/schema.sql`; notas del esquema en
> `.cursor/skills/database/schema/notes.md`). Este archivo en `db/` es el único
> dump versionado, junto a las migraciones.
> Verificación roundtrip: segunda base vacía (`playnex_verify_test`) cargada SOLO con
> `db/schema.sql` → `pg_dump` nuevo → `diff` VACÍO contra las primeras 2749 líneas.

## Acceso
- Tablas: `users` (email `citext`, soft-delete), `sessions` (hash de token, `revoked_at`/`expires_at`).
- Funciones: `purge_expired_sessions()` (SECURITY DEFINER; purga sesiones revocadas/vencidas >30 días).
- Índices: `ix_sessions_user_active` (parcial), `ix_sessions_expires_at`.

## Catálogo
- Tablas: `categories`, `products`, `product_variants` (12 slots `price_{audience}_{currency}_{mode,amount,margin_pct}` + `list_price`/`price_mode` legado), `product_images`, `storefront_pages`* , `page_versions`*.
- Funciones: `round_up_to_step` (IMMUTABLE), `forbid_mutation` (append-only). `unit_price` y `list_price_from_cost` se eliminaron en `0043`.
- Proveedor: `provider_orders`, `provider_variants`, `provider_sync_runs`, `provider_requests` (integración Vemper, allowlist DELETE).

## Checkout
- Tablas: `orders` (`currency BOB|USD`, `price_audience client|reseller`, `fx_rate_to_bob` congelado), `order_items` (snapshot), `idempotency_keys`, `exchange_rates` (append-only), `store_settings`.
- Índices: `ix_orders_guest_email` (parcial, creado por `0004`), unicidad de negocio por constraint.

## Pagos
- Tablas: `payments`, `payment_methods`, `wallets` (saldo), `wallet_ledger` (append-only + reversa única por pago), `webhook_events`, `jobs`, `refunds` (invitados + `order_item_id` del baseline).
- Índices: `uq_ledger_one_reversal_per_payment` (parcial sobre `wallet_ledger(payment_id)`).

## Antifraude
- Tablas: `fraud_settings`, `fraud_decisions` (append-only), `antifraud_events` (append-only), `antifraud_blocked_ips`, `antifraud_blocked_domains`, `registration_ip_observations`, `user_device_fingerprints`, `checkout_device_context`, `audit_log` (append-only).
- Trigger: `trg_fraud_settings_updated_at`.

## Entrega + Chat
- Tablas: `deliveries` (contenido cifrado), `conversations` (+ `note` de entrega), `messages`, `stock_units`, `stock_import_batches`.
- Función: `purge_refund_guest_contact` (SECURITY DEFINER; anoniza WhatsApp de refunds cerrados tras 30 días).
- Trigger: `trg_messages_touch_conversation`.

## Enums y triggers transversales
- Sin `CREATE TYPE`: los estados son `text` + constraint `CHECK` (fuente: `db/schema.sql`, cero `CREATE TYPE`).
- Triggers globales de `0001`: `trg_<tabla>_updated_at` (loop `DO` sobre toda tabla con `updated_at`; 18 instancias), `trg_wallet_ledger_apply`, `trg_wallet_ledger_append_only`, `trg_exchange_rates_append_only`, `trg_audit_log_append_only`; antifraude agrega `trg_fraud_decisions_append_only` y `trg_antifraud_events_append_only`.

## Migraciones NO incluidas (planeadas; qué cambiarían)
- **0008 vemper** — no existe en ninguna rama ni worktree (solo `specs/vemper/`; `STATUS.md:11` «No empezado»). Previsto: reconcilia CHECKs de `price_mode` con Catálogo `0003`, agrega `provider_variants.image_public_id`/`image_hash` y estado de alerta, redefine la vista de disponibilidad y `purge_provider_requests()` (`specs/vemper/spec.md:36`, `design.md:89-156`).
- **0009 admin** — no existe (solo `specs/admin/`, apply sin ejecutar). Previsto: índices aditivos `users(created_at DESC, id)` y `stock_units(variant_id, status)` (`specs/admin/design.md:419,421`); el de `orders(guest_email)` ya existe en `0004` (ver H3).
- **0010 cuenta** — existe en la rama `origin/feat/cuenta-app` (commit `1942b3c`; leída con `git show`, sin modificar). Cambios: tabla `user_tokens` (purpose `email_verify|password_reset`, `token_hash` único, 3 CHECKs de consistencia), 4 índices (2 parciales), función `purge_expired_user_tokens()` y grants condicionales a roles app prod/qa.
- **0011 pagos-reembolsos** — no existe como migración en ninguna rama (`spec/reembolso-por-item` trae solo specs de la enmienda); reformulada por ítem (`specs/pagos-reembolsos/spec.md:7`). Previsto (AC-R-18, `spec.md:101`): relaja `ck_refund_status` para incluir `'approved'`, agrega `refunds.approved_by`/`approved_at` + `ck_refund_approved`, índice único `uq_refunds_one_active_per_item` y índice de tope por ítem; `uq_refunds_one_active_per_conversation` de `0007` queda tal cual.

## Auditoría contra specs sellados (hallazgos)
- **H1 — Sin exigencia DDL faltante.** Todo DDL exigido por los 12 specs sellados existe en `0001`–`0007` (ejemplos con evidencia: `ix_orders_guest_email` → `db/schema.sql:1783`; `conversations.note` → `specs/entrega-chat/design.md:191`; slots de precio → `specs/catalogo/design.md:44-49`; tablas antifraude → `specs/antifraude/design.md:209-318`). Lo único ausente es exactamente lo planeado en `0008`–`0011`.
- **H2 — Heredadas del baseline sin consumidor de negocio.** `storefront_pages` (`db/schema.sql:1040`) y `page_versions` (`db/schema.sql:634`, marcadas * arriba) no aparecen en `specs/*/spec.md` sellados como exigencia DDL ni tienen consumidor en `src/`; solo las nombra la documentación del baseline (`specs/base/explore.md`) y la planeación del CMS (`specs/catalogo/spec.md:126`). Son de `0001`: no se tocan acá.
- **H3 — Micro-inconsistencia detectada (se reporta, no se corrige).** `specs/admin/design.md:420` afirma que el índice sobre `orders(guest_email)` está «ausente tras Checkout 0004», pero `0004_checkout.sql` ya lo crea (`db/schema.sql:1783`). Inofensivo: la propuesta es `CREATE INDEX IF NOT EXISTS`.
- `schema_migrations` (`db/schema.sql:946`) es infraestructura de dbmate, no negocio: la consumen dbmate y `scripts/pg-test-harness.test.mjs:349`.

## CMS — páginas HTML (`0025_content_pages.sql`, `0026_seed_legal_pages.sql`)

- Tablas: `content_pages` (borrador activo + `published_version_id` al snapshot vigente; CHECK de slug/título/HTML 131.072 bytes/estado/puntero) y `content_page_versions` (snapshots append-only con `trg_content_page_versions_append_only` y `UNIQUE (page_id, version)`). FK circular `fk_content_pages_published_version` con `ON DELETE RESTRICT`.
- `products.description_html` (aditivo, nullable, CHECK ≤ 20.480 bytes): `products.description` sigue siendo el texto plano derivado; sin backfill.
- Grants condicionales por rol `playnex_app_prod`/`playnex_app_qa`: `content_pages` SELECT/INSERT/UPDATE; `content_page_versions` SELECT/INSERT (sin DELETE/UPDATE).
- **Volcados:** hay UN solo dump: `db/schema.sql` (es el `schema_file` de `.dbmate.yml`; el espejo histórico dentro de `.cursor/` se eliminó en `esquema-indice`). Se lee por índice (`.cursor/skills/database/schema/notes.md` → `INDICE.md` → `tablas/`), nunca el dump entero. Regenerar con `dbmate dump`.
- **Reservadas:** `storefront_pages` y `page_versions` pertenecen a `home-editable`; `paginas-html` no las usa, modifica ni migra.

## Home editable (`0027_home_editable.sql`)

- `page_versions` suma columnas aditivas `revision integer NOT NULL DEFAULT 1`, `change_kind text NOT NULL DEFAULT 'save'`, `restored_from_version integer NULL`, con checks `page_versions_revision_check` (`revision > 0`), `page_versions_change_kind_check` (`seed|save|publish|restore`) y `page_versions_restored_from_check` (`NULL` o `> 0`).
- Sin datos, sin `DROP`/`TRUNCATE`; filas previas toman defaults. Rollback documentado en la migración: `DROP` de columnas nuevas exige dump previo de `page_versions` y OK explícito del dev.
- `db/schema.sql` regenerado desde `playnex_applyhome_test` (0027 aplicada); bloque `schema_migrations` incluye `0027`.

## Configuración de pagos admin (`0029_payment_config_admin.sql`)

- Tablas: `payment_method_credentials` (secreto cifrado por `(method_code, field_key)` con `version`), `payment_qr_versions` (asset de QR estático append-only con CHECK de formato `jpg|jpeg|png`, `sha256` bytea y único publicado parcial por método) y `admin_reauth_proofs` (prueba single-use con `session_id` FK `ON DELETE CASCADE` para no violar `purge_expired_sessions()`).
- Trigger `trg_payment_qr_versions_immutable`: prohíbe DELETE y UPDATE de columnas del asset; solo permite avanzar `status` y marcas de publicación/archivo.
- `email_templates_event_type_check` admite el octavo evento `seguridad.payment_config_changed` (pre-check de datos desconocidos e idempotente).
- Grants condicionales `playnex_app_prod`/`playnex_app_qa`: SELECT/INSERT/UPDATE en las 3 tablas (sin DELETE/TRUNCATE).
- `db/schema.sql` regenerado desde `playnex_applypagoscfg_test` (0029 aplicada); bloque `schema_migrations` incluye `0029`.

## Limpieza de esquema sin uso (`0043_drop_unused_price_fns_and_columns.sql`)

- Contract: elimina `unit_price()`, `list_price_from_cost()` y `product_variants.sku`, `discount_starts_at`, `discount_ends_at`, `reseller_price_override` (sin consumidores en `src/`, `tests/` ni objetos de BD). `provider_variants.image_hash` se mantiene: la consumen `markProviderImageAttempts` y `loadKnownProviderImageAssets` de `src/features/vemper/data/provider-images.ts`. `down` restaura columnas, constraints (NOT VALID) y funciones; los datos no los revive el `down` (dump previo en `/tmp`, 0 valores no nulos en las tablas locales).
- `db/schema.sql` regenerado con `dbmate dump` (0043) y `.cursor/skills/database/schema/**` con `schema-index.mjs`.

## Billetera en USD (`0053_wallet_usd.sql`)

- `wallets.balance_usd` es el saldo vivo (`>= 0`). `wallets.balance` y las filas del ledger con `amount`/`balance_after` quedan congelados como historia en Bs.
- Los asientos nuevos usan `wallet_ledger.amount_usd` y `balance_after_usd`. `ck_ledger_currency` exige una sola moneda por fila y `wallet_apply_entry()` rechaza asientos nuevos en Bs.
- La conversión única inserta un asiento `currency_conversion` por billetera con saldo (`conversion_source_bob`, `conversion_fx_rate`; half-up, piso 0.01). Después `trg_wallet_ledger_block_conversion` impide repetirla.
- Falla sin cambios si hay saldos y no hay tasa, o si algún saldo no cuadra con su ledger.
- `refunds.amount_usd`: monto USD del reembolso. Se rellena para solicitudes abiertas; las filas `done`/`rejected` anteriores a 0053 quedan en `NULL`.
- `down` solo corre si no hubo movimientos USD posteriores. Antes de aplicar en producción: dump previo y OK aparte.

## Cuatro precios por región y rol (`0054_variant_region_pricing.sql`)

- `product_variants.price_base_mode` (`manual` = base fija en `price_base_usd`; `derived` = la base es el costo en USD) y cuatro recargos `markup_{bolivia,foreign}_{client,reseller}_pct` (0–1000). Precio final: `round(base × (1 + %/100), 2)`. Base `NULL` en `manual` = precio incompleto.
- El backfill conserva el precio de cliente y revendedor y lo copia a ambas regiones. Solo corre la primera vez.
- Falla sin cambios si falta una tasa necesaria, si alguna variante viva no entra en 0–1000 % o si `default_commission_pct` supera 1000.
- Las columnas `price_{client,reseller}_*`, `price_mode` y `list_price` se conservan; `price_mode` y `list_price` se siguen llenando en los altas.
- `orders.price_region` (`bolivia` | `foreign`), `NULL` en pedidos históricos.
- `down` borra solo las columnas nuevas y pierde los precios cargados en ellas. Antes de aplicar en producción: dump previo y OK aparte.
