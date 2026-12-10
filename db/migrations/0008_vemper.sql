-- 0008_vemper.sql — Proveedores v2 (multi-proveedor): cuenta por proveedor,
-- disponibilidad fail-closed y costo con origen auditable.
-- Aditiva: no borra datos. `down` deja el esquema como estaba (checks NOT VALID).

-- migrate:up

-- 1) Vínculo variante↔proveedor sin acoplar al modelo de precio.
--    Catálogo 0003 mueve el precio a 4 slots: `price_mode` deja de decidir el vínculo.
ALTER TABLE product_variants DROP CONSTRAINT IF EXISTS ck_variant_provider_link;
ALTER TABLE product_variants ADD CONSTRAINT ck_variant_provider_link CHECK (
  (fulfillment_type IN ('provider_code', 'provider_topup')
     AND provider_variant_id IS NOT NULL)
  OR
  (fulfillment_type IN ('own_stock', 'manual_chat')
     AND provider_variant_id IS NULL)
);

-- 2) CHECK legado de comisión: el costo lo exige el resolver de Catálogo, no este CHECK.
ALTER TABLE product_variants DROP CONSTRAINT IF EXISTS ck_variant_commission_needs_cost;

-- 3) Imagen propia: sólo el public_id de Cloudinary; hash para no re-subir iguales.
ALTER TABLE provider_variants ADD COLUMN IF NOT EXISTS image_public_id text;
ALTER TABLE provider_variants ADD COLUMN IF NOT EXISTS image_hash text;

-- 4) Cuenta POR PROVEEDOR: saldo, umbral, tasa crédito→USD y capacidades.
--    Reemplaza `store_settings.provider_low_balance_usd` (queda legado inerte, D-2).
CREATE TABLE IF NOT EXISTS provider_accounts (
  provider                    text PRIMARY KEY
                              CHECK (provider ~ '^[a-z][a-z0-9_]{1,31}$'),
  display_name                text NOT NULL,
  enabled                     boolean NOT NULL DEFAULT false,
  cost_currency               text NOT NULL DEFAULT 'USD'
                              CHECK (cost_currency IN ('USD', 'CREDITS')),
  credits_usd_rate            numeric(14,6)
                              CHECK (credits_usd_rate IS NULL OR credits_usd_rate > 0),
  balance_amount              numeric(14,4),
  low_balance_threshold       numeric(14,4),
  balance_checked_at          timestamptz,
  low_balance_alerted_at      timestamptz,
  sync_interval_minutes       integer NOT NULL DEFAULT 15
                              CHECK (sync_interval_minutes > 0),
  stale_after_intervals       integer NOT NULL DEFAULT 3
                              CHECK (stale_after_intervals > 0),
  has_webhooks                boolean NOT NULL DEFAULT false,
  idempotency_window_seconds  integer
                              CHECK (idempotency_window_seconds IS NULL
                                     OR idempotency_window_seconds > 0),
  updated_at                  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_provider_accounts_rate
    CHECK (cost_currency <> 'CREDITS' OR credits_usd_rate IS NOT NULL)
);

-- 5) Origen del costo en créditos (auditoría); el costo canónico sigue en USD.
ALTER TABLE provider_variants
  ADD COLUMN IF NOT EXISTS cost_source_amount numeric(14,4),
  ADD COLUMN IF NOT EXISTS cost_source_currency character(3);

-- 6) Ningún proveedor literal: fuera los DEFAULT 'vemper'.
--    Los INSERT de negocio pasan el proveedor explícito (enmienda A-2 de Entrega).
ALTER TABLE provider_orders      ALTER COLUMN provider DROP DEFAULT;
ALTER TABLE provider_requests    ALTER COLUMN provider DROP DEFAULT;
ALTER TABLE provider_sync_runs   ALTER COLUMN provider DROP DEFAULT;
ALTER TABLE provider_variants    ALTER COLUMN provider DROP DEFAULT;

-- 7) Disponibilidad: FAIL-CLOSED POR PROVEEDOR, sin literales de proveedor.
--    Se oculta si el proveedor no tiene cuenta, está deshabilitado, saldo/umbral
--    NULL, saldo bajo, o su último sync 'ok' es más viejo que
--    sync_interval_minutes × stale_after_intervals (default 15 × 3 = 45 min).
--    Los planes de prueba (`is_trial`) no se publican (Z5: sólo demo controlada).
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
              ELSE false  -- antes: ELSE trataba cualquier tipo desconocido como proveedor
            END) AS is_available
FROM product_variants v
JOIN products p ON p.id = v.product_id
LEFT JOIN provider_variants pv ON pv.id = v.provider_variant_id
LEFT JOIN provider_accounts pa ON pa.provider = pv.provider;

-- 8) Retención de provider_requests (90 días) por lotes, acotada al rol app.
CREATE OR REPLACE FUNCTION purge_provider_requests(max_rows integer DEFAULT 5000)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_count integer;
BEGIN
  WITH victims AS (
    SELECT id FROM provider_requests
    WHERE created_at < now() - interval '90 days'
    ORDER BY created_at
    LIMIT max_rows
  )
  DELETE FROM provider_requests pr
  USING victims v
  WHERE pr.id = v.id;
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;
REVOKE ALL ON FUNCTION purge_provider_requests(integer) FROM PUBLIC;

-- 9) Grants al rol app (idempotente; sin DELETE salvo provider_requests).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE provider_variants   TO playnex_app_prod;
    GRANT SELECT, INSERT, UPDATE ON TABLE provider_sync_runs  TO playnex_app_prod;
    GRANT SELECT, INSERT, UPDATE ON TABLE provider_orders     TO playnex_app_prod;
    GRANT SELECT, INSERT, DELETE ON TABLE provider_requests   TO playnex_app_prod;
    GRANT SELECT, INSERT, UPDATE ON TABLE provider_accounts   TO playnex_app_prod;
    GRANT SELECT, INSERT, UPDATE ON TABLE webhook_events      TO playnex_app_prod;
    GRANT SELECT, INSERT, UPDATE ON TABLE deliveries          TO playnex_app_prod;
    GRANT EXECUTE ON FUNCTION purge_provider_requests(integer) TO playnex_app_prod;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE provider_variants   TO playnex_app_qa;
    GRANT SELECT, INSERT, UPDATE ON TABLE provider_sync_runs  TO playnex_app_qa;
    GRANT SELECT, INSERT, UPDATE ON TABLE provider_orders     TO playnex_app_qa;
    GRANT SELECT, INSERT, DELETE ON TABLE provider_requests   TO playnex_app_qa;
    GRANT SELECT, INSERT, UPDATE ON TABLE provider_accounts   TO playnex_app_qa;
    GRANT SELECT, INSERT, UPDATE ON TABLE webhook_events      TO playnex_app_qa;
    GRANT SELECT, INSERT, UPDATE ON TABLE deliveries          TO playnex_app_qa;
    GRANT EXECUTE ON FUNCTION purge_provider_requests(integer) TO playnex_app_qa;
  END IF;
END $$;

-- migrate:down

-- Vista original (sin saldo/frescura ni guard de prueba).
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
              ELSE COALESCE(pv.is_active AND pv.missing_since IS NULL
                            AND (pv.stock IS NULL OR pv.stock > 0), false)
            END) AS is_available
FROM product_variants v
JOIN products p ON p.id = v.product_id
LEFT JOIN provider_variants pv ON pv.id = v.provider_variant_id;

DROP FUNCTION IF EXISTS purge_provider_requests(integer);

-- Restaurar los DEFAULT 'vemper' para dejar el esquema como estaba.
ALTER TABLE provider_orders      ALTER COLUMN provider SET DEFAULT 'vemper';
ALTER TABLE provider_requests    ALTER COLUMN provider SET DEFAULT 'vemper';
ALTER TABLE provider_sync_runs   ALTER COLUMN provider SET DEFAULT 'vemper';
ALTER TABLE provider_variants    ALTER COLUMN provider SET DEFAULT 'vemper';

ALTER TABLE provider_variants
  DROP COLUMN IF EXISTS cost_source_currency,
  DROP COLUMN IF EXISTS cost_source_amount;

DROP TABLE IF EXISTS provider_accounts;

-- store_settings.provider_low_balance_usd NO se toca: nunca se agregó en 0008.
ALTER TABLE provider_variants
  DROP COLUMN IF EXISTS image_hash,
  DROP COLUMN IF EXISTS image_public_id;

-- NOT VALID: no rompe filas existentes; se aplica a partir de acá.
ALTER TABLE product_variants ADD CONSTRAINT ck_variant_commission_needs_cost
  CHECK (price_mode <> 'commission' OR cost_amount IS NOT NULL) NOT VALID;
ALTER TABLE product_variants DROP CONSTRAINT IF EXISTS ck_variant_provider_link;
ALTER TABLE product_variants ADD CONSTRAINT ck_variant_provider_link CHECK (
  (fulfillment_type IN ('provider_code', 'provider_topup')
     AND provider_variant_id IS NOT NULL AND price_mode = 'commission')
  OR
  (fulfillment_type IN ('own_stock', 'manual_chat')
     AND provider_variant_id IS NULL AND price_mode = 'fixed')) NOT VALID;

