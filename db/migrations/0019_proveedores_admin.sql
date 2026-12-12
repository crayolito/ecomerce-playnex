-- 0019_proveedores_admin.sql — Admin de proveedores por pantalla
-- (specs/admin-proveedores). Aditiva y reversible: columnas/tablas nuevas,
-- taxonomía del proveedor, validación del espejo y backfills documentados.
-- Número 0019: 0017/0018 ya están tomados por `spec/e1-secretos-reposo`.

-- migrate:up

-- 1) Intervalo de sync por proveedor: 30 min–8 h, default 30 (AC-SYNC-1).
--    El backfill sube a 30 las filas legadas (< 30) antes de endurecer el CHECK.
UPDATE provider_accounts SET sync_interval_minutes = 30 WHERE sync_interval_minutes < 30;
ALTER TABLE provider_accounts ALTER COLUMN sync_interval_minutes SET DEFAULT 30;
ALTER TABLE provider_accounts
  DROP CONSTRAINT IF EXISTS provider_accounts_sync_interval_minutes_check;
ALTER TABLE provider_accounts
  ADD CONSTRAINT provider_accounts_sync_interval_minutes_check
  CHECK (sync_interval_minutes BETWEEN 30 AND 480);

-- Frescura acotada: 1..24 intervalos (la vista multiplica ambos valores).
ALTER TABLE provider_accounts
  DROP CONSTRAINT IF EXISTS provider_accounts_stale_after_intervals_check;
ALTER TABLE provider_accounts
  ADD CONSTRAINT provider_accounts_stale_after_intervals_check
  CHECK (stale_after_intervals BETWEEN 1 AND 24);

-- 2) Corridas de sync: origen (cron|manual), quién la pidió y cooldown por proveedor.
--    `trigger` es palabra reservada en PG: la columna va citada.
ALTER TABLE provider_sync_runs
  ADD COLUMN IF NOT EXISTS "trigger" text NOT NULL DEFAULT 'cron';
ALTER TABLE provider_sync_runs
  ADD COLUMN IF NOT EXISTS requested_by uuid REFERENCES users(id);
ALTER TABLE provider_sync_runs
  DROP CONSTRAINT IF EXISTS provider_sync_runs_trigger_check;
ALTER TABLE provider_sync_runs
  ADD CONSTRAINT provider_sync_runs_trigger_check
  CHECK ("trigger" IN ('cron', 'manual'));
CREATE INDEX IF NOT EXISTS ix_provider_sync_runs_provider_trigger_started
  ON provider_sync_runs (provider, "trigger", started_at DESC);

-- 3) Taxonomía del proveedor (Vemper GET /categories). Sin taxonomía inventada:
--    ZonaMovie agrupa por plan_type/bouquets (D-3) y no escribe acá.
CREATE TABLE IF NOT EXISTS provider_categories (
  provider       text NOT NULL,
  external_id    text NOT NULL,
  name           text NOT NULL,
  slug           text,
  state          boolean,
  product_count  integer CHECK (product_count IS NULL OR product_count >= 0),
  last_seen_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, external_id)
);
CREATE INDEX IF NOT EXISTS ix_provider_categories_provider_name
  ON provider_categories (provider, name);

-- 4) Espejo: categorías del ítem y validación contra nuestro formato (AC-VAL).
--    `pending` = recién insertado, todavía sin validar; la vista lo oculta.
ALTER TABLE provider_variants
  ADD COLUMN IF NOT EXISTS category_external_ids text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS validation_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS validation_reasons jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS validated_at timestamptz;
ALTER TABLE provider_variants
  DROP CONSTRAINT IF EXISTS provider_variants_validation_status_check;
ALTER TABLE provider_variants
  ADD CONSTRAINT provider_variants_validation_status_check
  CHECK (validation_status IN ('valid', 'invalid', 'pending'));
CREATE INDEX IF NOT EXISTS ix_provider_variants_categories
  ON provider_variants USING gin (category_external_ids);
CREATE INDEX IF NOT EXISTS ix_provider_variants_validation
  ON provider_variants (provider, validation_status);

-- 5) Marca "nuevo" del admin (AC-CAT-5). Nunca se muestra en la tienda.
ALTER TABLE products ADD COLUMN IF NOT EXISTS is_new boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS ix_products_is_new
  ON products (is_new) WHERE is_new;

-- 6) Disponibilidad: un ítem inválido no se publica, sin sobrescribir `is_enabled`.
--    Misma definición de 0008 + `pv.validation_status = 'valid'` en las ramas proveedor.
CREATE OR REPLACE VIEW v_variant_availability AS
SELECT v.id AS variant_id,
       v.product_id,
       (v.is_enabled
        AND v.deleted_at IS NULL
        AND p.deleted_at IS NULL
        AND p.status = 'active'
        AND CASE v.fulfillment_type
              WHEN 'own_stock' THEN EXISTS (
                SELECT 1 FROM stock_units su
                WHERE su.variant_id = v.id AND su.status = 'available')
              WHEN 'manual_chat' THEN true
              WHEN 'provider_code' THEN
                COALESCE(
                  pv.is_active
                  AND pv.missing_since IS NULL
                  AND (pv.stock IS NULL OR pv.stock > 0)
                  AND pv.validation_status = 'valid'
                  AND pa.enabled
                  AND pa.balance_amount IS NOT NULL
                  AND pa.low_balance_threshold IS NOT NULL
                  AND pa.balance_amount >= pa.low_balance_threshold
                  AND pv.additional_fields->>'is_trial' IS DISTINCT FROM 'true'
                  AND EXISTS (
                    SELECT 1 FROM provider_sync_runs r
                    WHERE r.provider = pv.provider
                      AND r.status = 'ok'
                      AND r.finished_at >= now() - make_interval(
                            mins => pa.sync_interval_minutes * pa.stale_after_intervals)),
                  false)
              WHEN 'provider_topup' THEN
                COALESCE(
                  pv.is_active
                  AND pv.missing_since IS NULL
                  AND (pv.stock IS NULL OR pv.stock > 0)
                  AND pv.validation_status = 'valid'
                  AND pa.enabled
                  AND pa.balance_amount IS NOT NULL
                  AND pa.low_balance_threshold IS NOT NULL
                  AND pa.balance_amount >= pa.low_balance_threshold
                  AND pv.additional_fields->>'is_trial' IS DISTINCT FROM 'true'
                  AND EXISTS (
                    SELECT 1 FROM provider_sync_runs r
                    WHERE r.provider = pv.provider
                      AND r.status = 'ok'
                      AND r.finished_at >= now() - make_interval(
                            mins => pa.sync_interval_minutes * pa.stale_after_intervals)),
                  false)
              ELSE false
            END) AS is_available
FROM product_variants v
JOIN products p ON p.id = v.product_id
LEFT JOIN provider_variants pv ON pv.id = v.provider_variant_id
LEFT JOIN provider_accounts pa ON pa.provider = pv.provider;

-- 7) TTL de reserva: el comportamiento actual es 20 min (constante del código);
--    el default de la columna (15) era el valor legado sin uso. Sólo se toca si
--    sigue en ese default.
UPDATE store_settings SET reservation_ttl_minutes = 20 WHERE reservation_ttl_minutes = 15;

-- 8) Grants al rol app (idempotente; misma política que 0008).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE provider_categories TO playnex_app_prod;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE provider_categories TO playnex_app_qa;
  END IF;
END $$;

-- migrate:down

-- Vista de 0008 (sin validación del espejo).
CREATE OR REPLACE VIEW v_variant_availability AS
SELECT v.id AS variant_id,
       v.product_id,
       (v.is_enabled
        AND v.deleted_at IS NULL
        AND p.deleted_at IS NULL
        AND p.status = 'active'
        AND CASE v.fulfillment_type
              WHEN 'own_stock' THEN EXISTS (
                SELECT 1 FROM stock_units su
                WHERE su.variant_id = v.id AND su.status = 'available')
              WHEN 'manual_chat' THEN true
              WHEN 'provider_code' THEN
                COALESCE(
                  pv.is_active
                  AND pv.missing_since IS NULL
                  AND (pv.stock IS NULL OR pv.stock > 0)
                  AND pa.enabled
                  AND pa.balance_amount IS NOT NULL
                  AND pa.low_balance_threshold IS NOT NULL
                  AND pa.balance_amount >= pa.low_balance_threshold
                  AND pv.additional_fields->>'is_trial' IS DISTINCT FROM 'true'
                  AND EXISTS (
                    SELECT 1 FROM provider_sync_runs r
                    WHERE r.provider = pv.provider
                      AND r.status = 'ok'
                      AND r.finished_at >= now() - make_interval(
                            mins => pa.sync_interval_minutes * pa.stale_after_intervals)),
                  false)
              WHEN 'provider_topup' THEN
                COALESCE(
                  pv.is_active
                  AND pv.missing_since IS NULL
                  AND (pv.stock IS NULL OR pv.stock > 0)
                  AND pa.enabled
                  AND pa.balance_amount IS NOT NULL
                  AND pa.low_balance_threshold IS NOT NULL
                  AND pa.balance_amount >= pa.low_balance_threshold
                  AND pv.additional_fields->>'is_trial' IS DISTINCT FROM 'true'
                  AND EXISTS (
                    SELECT 1 FROM provider_sync_runs r
                    WHERE r.provider = pv.provider
                      AND r.status = 'ok'
                      AND r.finished_at >= now() - make_interval(
                            mins => pa.sync_interval_minutes * pa.stale_after_intervals)),
                  false)
              ELSE false
            END) AS is_available
FROM product_variants v
JOIN products p ON p.id = v.product_id
LEFT JOIN provider_variants pv ON pv.id = v.provider_variant_id
LEFT JOIN provider_accounts pa ON pa.provider = pv.provider;

DROP INDEX IF EXISTS ix_products_is_new;
ALTER TABLE products DROP COLUMN IF EXISTS is_new;

DROP INDEX IF EXISTS ix_provider_variants_validation;
DROP INDEX IF EXISTS ix_provider_variants_categories;
ALTER TABLE provider_variants
  DROP CONSTRAINT IF EXISTS provider_variants_validation_status_check;
ALTER TABLE provider_variants
  DROP COLUMN IF EXISTS validated_at,
  DROP COLUMN IF EXISTS validation_reasons,
  DROP COLUMN IF EXISTS validation_status,
  DROP COLUMN IF EXISTS category_external_ids;

DROP INDEX IF EXISTS ix_provider_categories_provider_name;
DROP TABLE IF EXISTS provider_categories;

DROP INDEX IF EXISTS ix_provider_sync_runs_provider_trigger_started;
ALTER TABLE provider_sync_runs
  DROP CONSTRAINT IF EXISTS provider_sync_runs_trigger_check;
ALTER TABLE provider_sync_runs
  DROP COLUMN IF EXISTS requested_by,
  DROP COLUMN IF EXISTS "trigger";

-- Valores: el backfill del intervalo no necesita reversa (todo >= 30 cumple el
-- CHECK previo `> 0`); el del TTL vuelve a 15 donde quedó el valor del backfill.
UPDATE store_settings SET reservation_ttl_minutes = 15 WHERE reservation_ttl_minutes = 20;

ALTER TABLE provider_accounts
  DROP CONSTRAINT IF EXISTS provider_accounts_stale_after_intervals_check;
ALTER TABLE provider_accounts
  ADD CONSTRAINT provider_accounts_stale_after_intervals_check
  CHECK (stale_after_intervals > 0);

ALTER TABLE provider_accounts ALTER COLUMN sync_interval_minutes SET DEFAULT 15;
ALTER TABLE provider_accounts
  DROP CONSTRAINT IF EXISTS provider_accounts_sync_interval_minutes_check;
ALTER TABLE provider_accounts
  ADD CONSTRAINT provider_accounts_sync_interval_minutes_check
  CHECK (sync_interval_minutes > 0);
