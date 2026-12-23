-- migrate:up

-- catalogo-pedidos-base-usd (etapa B): umbrales de antifraude de pedidos en USD.
-- Las columnas BOB quedan como legado de lectura para pedidos historicos.
ALTER TABLE fraud_settings
  ADD COLUMN IF NOT EXISTS high_value_threshold_usd numeric(14,2),
  ADD COLUMN IF NOT EXISTS manual_review_threshold_usd numeric(14,2);

ALTER TABLE fraud_settings
  DROP CONSTRAINT IF EXISTS fraud_settings_high_value_threshold_usd_check;
ALTER TABLE fraud_settings
  ADD CONSTRAINT fraud_settings_high_value_threshold_usd_check
  CHECK (high_value_threshold_usd IS NULL OR high_value_threshold_usd >= 0);

ALTER TABLE fraud_settings
  DROP CONSTRAINT IF EXISTS fraud_settings_manual_review_threshold_usd_check;
ALTER TABLE fraud_settings
  ADD CONSTRAINT fraud_settings_manual_review_threshold_usd_check
  CHECK (manual_review_threshold_usd IS NULL OR manual_review_threshold_usd >= 0);

-- Backfill con la ultima tasa USD->BOB publicada (half-up a centavos).
WITH latest_rate AS (
  SELECT rate
  FROM exchange_rates
  WHERE base_currency = 'USD' AND quote_currency = 'BOB'
  ORDER BY created_at DESC, id DESC
  LIMIT 1
)
UPDATE fraud_settings fs
SET high_value_threshold_usd = CASE
      WHEN fs.high_value_threshold_usd IS NULL
        AND fs.high_value_threshold_bob IS NOT NULL
      THEN round(fs.high_value_threshold_bob / lr.rate, 2)
      ELSE fs.high_value_threshold_usd
    END,
    manual_review_threshold_usd = CASE
      WHEN fs.manual_review_threshold_usd IS NULL
        AND fs.manual_review_threshold_bob IS NOT NULL
      THEN round(fs.manual_review_threshold_bob / lr.rate, 2)
      ELSE fs.manual_review_threshold_usd
    END
FROM latest_rate lr
WHERE fs.id = true;

-- El motor habilitado exige umbrales USD validos. Se crea NOT VALID para no
-- romper una fila habilitada sin tasa al migrar; una vez que los datos cumplen,
-- se valida. Cualquier UPDATE posterior queda sujeto al CHECK igual.
ALTER TABLE fraud_settings DROP CONSTRAINT IF EXISTS ck_fraud_enable_thresholds;
ALTER TABLE fraud_settings
  ADD CONSTRAINT ck_fraud_enable_thresholds CHECK (
    enabled = false
    OR (
      high_value_threshold_usd IS NOT NULL
      AND manual_review_threshold_usd IS NOT NULL
      AND manual_review_threshold_usd >= high_value_threshold_usd
    )
  ) NOT VALID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM fraud_settings
    WHERE enabled = true
      AND (
        high_value_threshold_usd IS NULL
        OR manual_review_threshold_usd IS NULL
        OR manual_review_threshold_usd < high_value_threshold_usd
      )
  ) THEN
    ALTER TABLE fraud_settings VALIDATE CONSTRAINT ck_fraud_enable_thresholds;
  END IF;
END $$;

-- migrate:down

-- Guardia: restaurar la regla BOB exige que ninguna fila habilitada quede sin
-- umbrales BOB validos (el down no degrada silenciosamente el esquema).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM fraud_settings
    WHERE enabled = true
      AND (
        high_value_threshold_bob IS NULL
        OR manual_review_threshold_bob IS NULL
        OR manual_review_threshold_bob < high_value_threshold_bob
      )
  ) THEN
    RAISE EXCEPTION 'down 0052_fraud_settings_usd_thresholds abortado: hay antifraude habilitado sin umbrales BOB validos; cargar umbrales BOB antes de revertir';
  END IF;
END $$;

ALTER TABLE fraud_settings DROP CONSTRAINT IF EXISTS ck_fraud_enable_thresholds;
ALTER TABLE fraud_settings
  ADD CONSTRAINT ck_fraud_enable_thresholds CHECK (
    enabled = false
    OR (
      high_value_threshold_bob IS NOT NULL
      AND manual_review_threshold_bob IS NOT NULL
      AND manual_review_threshold_bob >= high_value_threshold_bob
    )
  );

ALTER TABLE fraud_settings
  DROP CONSTRAINT IF EXISTS fraud_settings_manual_review_threshold_usd_check;
ALTER TABLE fraud_settings
  DROP CONSTRAINT IF EXISTS fraud_settings_high_value_threshold_usd_check;
ALTER TABLE fraud_settings
  DROP COLUMN IF EXISTS manual_review_threshold_usd,
  DROP COLUMN IF EXISTS high_value_threshold_usd;
