-- migrate:up
-- Stock numérico opcional por variante (manual_chat). NULL = sin tope / no aplica.
-- Idempotente: ADD COLUMN IF NOT EXISTS + CHECK recreado; vista recreada con DROP+CREATE.
ALTER TABLE product_variants
  ADD COLUMN IF NOT EXISTS stock_quantity integer NULL;

ALTER TABLE product_variants
  DROP CONSTRAINT IF EXISTS product_variants_stock_quantity_check;

ALTER TABLE product_variants
  ADD CONSTRAINT product_variants_stock_quantity_check
  CHECK (stock_quantity IS NULL OR stock_quantity >= 0);

-- manual_chat: disponible si stock_quantity IS NULL OR stock_quantity > 0.
-- own_stock / provider_* conservan la semántica de 0019.
DROP VIEW IF EXISTS v_variant_availability;

CREATE VIEW v_variant_availability AS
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
              WHEN 'manual_chat' THEN (v.stock_quantity IS NULL OR v.stock_quantity > 0)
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

-- migrate:down
-- Restaura la vista de 0019 (manual_chat siempre true) y quita la columna si no hay datos.
DROP VIEW IF EXISTS v_variant_availability;

CREATE VIEW v_variant_availability AS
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

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM product_variants WHERE stock_quantity IS NOT NULL
  ) THEN
    RAISE EXCEPTION
      'down 0037_variante_stock_numerico abortado: hay variantes con stock_quantity; preservar el contenido';
  END IF;
  ALTER TABLE product_variants DROP CONSTRAINT IF EXISTS product_variants_stock_quantity_check;
  ALTER TABLE product_variants DROP COLUMN IF EXISTS stock_quantity;
END $$;
