# Esquema por feature — `db/schema.sql`

Mapa de tablas del esquema: qué migración crea cada una y qué feature del
dominio la posee. Fuente: migraciones de `db/migrations/` y el dump canónico
`db/schema.sql`. Para regenerar el dump: `dbmate dump` en LOCAL contra una base
con todas las migraciones aplicadas (`scripts/pg-test-bootstrap.mjs`) — ver
`db/SCHEMA-NOTES.md` y `.cursor/skills/database/schema/notes.md`.

> **Nota sobre 0001 (baseline).** El baseline nació cruzado: una única
> migración crea tablas de casi todos los dominios. La feature dueña de cada
> tabla queda documentada acá; la migración que la crea sigue siendo `0001`
> para la mayoría. Las features posteriores son aditivas (columnas, índices,
> constraints) y se listan como "toques".

## Índice de migraciones

| Migración | Feature | Qué hace |
|---|---|---|
| `0001_baseline` | transversal | Baseline: 28 tablas, triggers, funciones, vista de disponibilidad |
| `0002_sessions` | cuenta | Tabla `sessions` + purga de sesiones vencidas |
| `0003_catalogo_precios` | catálogo | 12 slots de precio en `product_variants` (client/reseller × BOB/USD) |
| `0004_checkout` | checkout | `idempotency_keys`, `orders.price_audience` y `fx_rate_to_bob` congelado |
| `0005_pagos` | pagos | Unicidad de pago abierto y de reversa por pago |
| `0006_antifraude` | antifraude | 8 tablas de antifraude + triggers append-only |
| `0007_entrega_chat` | entrega / chat | `conversations.note`, settings de contacto y alertas |
| `0008_vemper` | proveedores | `provider_accounts`, imagen/costo propio de la variante, vista fail-closed |
| `0009_admin_indexes` | admin | Índice `users(created_at DESC, id)` para listados admin |
| `0010_cuenta` | cuenta | `user_tokens` (verificación de email / reset de password) |
| `0011_pagos_reembolsos` | pagos | Reembolso por ítem: `approved_by/at`, unicidad por ítem |
| `0012` | — | **No existe (hueco)**: número reservado, nunca tuvo contenido. Ver `docs/specs-historico/antifraude/spec.md` |
| `0013_pagos_refund_item_not_null` | pagos | `refunds.order_item_id` obligatorio para filas nuevas (NOT VALID) |
| `0014_proveedores_cost_source_currency` | proveedores | `provider_variants.cost_source_currency` pasa de `character(3)` a `text` |
| `0015_proveedores_resiliencia` | proveedores | Interruptor por proveedor (circuit breaker), edad máxima configurable (orden a "requiere acción") sobre `provider_accounts` |
| `0016_entrega_chat_cierre_trazado` | chat | `conversations.closed_by_type` (enmienda 6 de entrega-chat) |
| `0017_webhook_events_redaccion` | pagos | Redacción (scrub) de `webhook_events.messages` y prohibición de `kind='credential'` |
| `0018_webhook_events_contract` | pagos | Contrato del webhook: el evento deja de tener dónde guardar su cuerpo |
| `0019_proveedores_admin` | proveedores | Tabla `provider_categories` (taxonomía), espejo y backfills documentados |
| `0020_provider_catalog_keyset` | proveedores | Índice de expresión keyset para el catálogo espejo (AC-CAT-2) |
| `0021_google_login` | cuenta | `user_identities`: login con identidad externa (Google); contraseña deja de ser obligatoria |
| `0022_default_currency` | admin | `store_settings.default_currency` (default configurable del Admin, nace BOB) |
| `0023_email_templates` | plantillas-correo | `email_templates` + `email_template_versions` + `order_access_tokens` |
| `0024_entrega_chat_inbox_index` | entrega / chat | Índice keyset de la bandeja de soporte (created_at DESC, id DESC) |
| `0025_content_pages` | paginas-html | `content_pages` + `content_page_versions` (borrador activo + snapshot publicado) |
| `0026_seed_legal_pages` | paginas-html | Seed de páginas legales sobre `content_pages` |
| `0027_home_editable` | paginas-html | `page_versions`: versionado y concurrencia optimista para la home |
| `0028_site_theme` | tema-sitio | `site_theme` (singleton publicado) + `site_theme_versions` (historial append-only) |
| `0029_payment_config_admin` | pagos | `payment_method_credentials` (cifrado), `payment_qr_versions`, `admin_reauth_proofs` |
| `0043_drop_unused_price_fns_and_columns` | catálogo / proveedores | Contract: drop de `unit_price()`, `list_price_from_cost()` y columnas legacy sin uso |

## Cuenta / acceso

| Tabla | Creada en | Toques posteriores |
|---|---|---|
| `users` | 0001 | índice admin `ix_users_created_at_id` (0009) |
| `sessions` | 0002 | — |
| `user_tokens` | 0010 | — |
| `user_identities` | 0021 | identidad externa (Google), contraseña opcional |

Funciones: `purge_expired_sessions()` (0002), `purge_expired_user_tokens()` (0010).

## Catálogo

| Tabla | Creada en | Toques posteriores |
|---|---|---|
| `categories` | 0001 | — |
| `products` | 0001 | — |
| `product_images` | 0001 | — |
| `product_variants` | 0001 | 12 slots de precio + checks (0003); drop de `sku`, `discount_starts_at`, `discount_ends_at`, `reseller_price_override` (0043) |

Funciones `unit_price()` y `list_price_from_cost()`: eliminadas en `0043`
(contract de funciones legacy sin consumidores).

Vista `v_variant_availability`: creada en 0001, redefinida dos veces por
`0008` (fail-closed por proveedor, sin literales, oculta planes de prueba).

## Proveedores (integración Vemper y siguientes)

| Tabla | Creada en | Toques posteriores |
|---|---|---|
| `provider_orders` | 0001 | default de proveedor quitado (0008) |
| `provider_variants` | 0001 | slots de precio (0003); `image_public_id`, `image_hash`, `cost_source_amount` (0008); `cost_source_currency` a `text` (0014). `image_hash` se mantiene: la usa `src/features/vemper/data/provider-images.ts` |
| `provider_sync_runs` | 0001 | default de proveedor quitado (0008) |
| `provider_requests` | 0001 | default de proveedor quitado (0008) |
| `provider_accounts` | 0008 | interruptor y edad máxima (0015); taxonomía (0019) |
| `provider_categories` | 0019 | taxonomía de proveedores (espejo admin) |

Funciones: `purge_provider_requests(90d)` (0008). Allowlist DELETE de app:
`provider_requests` (baseline).

## Checkout / pedidos

| Tabla | Creada en | Toques posteriores |
|---|---|---|
| `orders` | 0001 | `price_audience` y `fx_rate_to_bob` (0004); índice `guest_email` (0004); tokens de acceso por pedido (0023) |
| `order_items` | 0001 | — |
| `idempotency_keys` | 0004 | — |
| `order_access_tokens` | 0023 | acceso al pedido por token (expira) |
| `exchange_rates` | 0001 | append-only desde el baseline |
| `store_settings` | 0001 | contacto/alertas (0007); moneda default (0022) |
| `stock_units` | 0001 | índices de stock disponibles/expiración/ítem (0001) |
| `stock_import_batches` | 0001 | — |

## Pagos

| Tabla | Creada en | Toques posteriores |
|---|---|---|
| `payments` | 0001 | `uq_payments_one_open` (0005) |
| `payment_methods` | 0001 | — |
| `wallets` | 0001 | — |
| `wallet_ledger` | 0001 | `uq_ledger_one_reversal_per_payment` (0005) |
| `webhook_events` | 0001 | FK explícita a `provider_orders` (0008); redacción de mensajes (0017), contrato sin cuerpo (0018) |
| `refunds` | 0001 | `approved_by`/`approved_at` + unicidad por ítem (0011); `ck_refund_item_not_null` NOT VALID (0013) |
| `payment_method_credentials` | 0029 | credenciales cifradas por método (unicidad método+campo) |
| `payment_qr_versions` | 0029 | versiones de QR estático por método |

Funciones: `purge_refund_guest_contact()` (0007).

## Antifraude

| Tabla | Creada en |
|---|---|
| `fraud_settings` | 0006 |
| `fraud_decisions` | 0006 |
| `antifraud_events` | 0006 |
| `antifraud_blocked_ips` | 0006 |
| `antifraud_blocked_domains` | 0006 |
| `registration_ip_observations` | 0006 |
| `user_device_fingerprints` | 0006 |
| `checkout_device_context` | 0006 |
| `audit_log` (transversal, consumida por antifraude/admin) | 0001 |

## Entrega

| Tabla | Creada en | Toques posteriores |
|---|---|---|
| `deliveries` | 0001 | — |

## Plantillas de correo

| Tabla | Creada en | Toques posteriores |
|---|---|---|
| `email_templates` | 0023 | personalización activa por evento; sin fila ⇒ default de código |
| `email_template_versions` | 0023 | historial append-only |

## Chat

| Tabla | Creada en | Toques posteriores |
|---|---|---|
| `conversations` | 0001 | `note` de entrega + check de largo (0007); `closed_by_type` (0016); índice keyset de bandeja admin `ix_conversations_admin_keyset` (0024) |
| `messages` | 0001 | trigger `trg_messages_touch_conversation` (0007) |

## Admin

Admin no tiene tablas propias: opera sobre catálogo, pedidos, stock y
usuarios. Su huella en el esquema es de índices de listado:
`ix_users_created_at_id` (0009). El índice de stock por variante
(`ix_stock_available`) es del baseline 0001, no de admin. Ajustes en
`store_settings` (moneda default, 0022) y pruebas de re-autenticación
(`admin_reauth_proofs`, 0029).

## Storefront / CMS

| Tabla | Creada en |
|---|---|
| `storefront_pages` | 0001 |
| `page_versions` | 0001 |
| `content_pages` | 0025 |
| `content_page_versions` | 0025 |
| `site_theme` | 0028 |
| `site_theme_versions` | 0028 |

Heredadas del baseline sin consumidor de negocio aún (ver auditoría en
`db/SCHEMA-NOTES.md`).

## Infraestructura

| Tabla | Creada en | Dueño |
|---|---|---|
| `jobs` | 0001 | infra de trabajos en background |
| `schema_migrations` | dbmate | bookkeeping de migraciones, no negocio |
