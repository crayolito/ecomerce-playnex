-- migrate:up

-- precios-region-entrega-billetera-usd (S2, S3, S5): one USD base plus four markups per variant.
-- final = round(base * (1 + markup / 100), 2). 'derived' ties the base to the variant cost.
-- Legacy price columns stay untouched. Existing table-level grants cover the new columns.
LOCK TABLE product_variants IN ACCESS EXCLUSIVE MODE;

DO $$
DECLARE
  fx numeric;
  needs_fx integer;
  invalid integer;
BEGIN
  IF EXISTS (SELECT 1 FROM store_settings WHERE default_commission_pct > 1000) THEN
    RAISE EXCEPTION '0054: store_settings.default_commission_pct supera 1000%%';
  END IF;

  -- Backfill only on the first run: rerunning must not overwrite prices edited afterwards.
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = 'product_variants' AND column_name = 'price_base_mode'
  ) THEN
    RETURN;
  END IF;

  ALTER TABLE product_variants
    ADD COLUMN IF NOT EXISTS price_base_mode text NOT NULL DEFAULT 'manual',
    ADD COLUMN IF NOT EXISTS price_base_usd numeric(14,2),
    ADD COLUMN IF NOT EXISTS markup_bolivia_client_pct numeric(8,4) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS markup_bolivia_reseller_pct numeric(8,4) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS markup_foreign_client_pct numeric(8,4) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS markup_foreign_reseller_pct numeric(8,4) NOT NULL DEFAULT 0;

  SELECT rate INTO fx FROM exchange_rates
   WHERE base_currency = 'USD' AND quote_currency = 'BOB'
   ORDER BY created_at DESC, id DESC LIMIT 1;

  -- A slot is present when the previous resolver would have priced it.
  CREATE TEMP TABLE mig0054 ON COMMIT DROP AS
  SELECT v.id,
         (v.deleted_at IS NOT NULL OR p.deleted_at IS NOT NULL) AS gone,
         CASE v.price_client_usd_mode WHEN 'manual' THEN v.price_client_usd_amount IS NOT NULL
           ELSE v.cost_amount IS NOT NULL AND v.price_client_usd_margin_pct IS NOT NULL END AS c_ok,
         CASE v.price_reseller_usd_mode WHEN 'manual' THEN v.price_reseller_usd_amount IS NOT NULL
           ELSE v.cost_amount IS NOT NULL AND v.price_reseller_usd_margin_pct IS NOT NULL END AS r_ok,
         v.price_client_usd_mode AS c_mode, v.price_client_usd_amount AS c_amt, v.price_client_usd_margin_pct AS c_pct,
         v.price_reseller_usd_mode AS r_mode, v.price_reseller_usd_amount AS r_amt, v.price_reseller_usd_margin_pct AS r_pct,
         v.cost_amount, v.cost_currency,
         NULL::numeric AS c_price, NULL::numeric AS r_price,
         NULL::text AS mode, NULL::numeric AS base, NULL::numeric AS c_new, NULL::numeric AS r_new
    FROM product_variants v JOIN products p ON p.id = v.product_id;

  DELETE FROM mig0054 WHERE NOT c_ok AND NOT r_ok;

  UPDATE mig0054 SET r_mode = c_mode, r_amt = c_amt, r_pct = c_pct WHERE NOT r_ok;
  UPDATE mig0054 SET c_mode = r_mode, c_amt = r_amt, c_pct = r_pct WHERE NOT c_ok;

  UPDATE mig0054 SET mode = 'derived', c_new = c_pct, r_new = r_pct
   WHERE c_mode = 'derived' AND r_mode = 'derived';

  IF fx IS NULL THEN
    SELECT count(*) INTO needs_fx FROM mig0054 WHERE mode IS NULL AND cost_currency = 'BOB' AND NOT gone;
    IF needs_fx > 0 THEN
      RAISE EXCEPTION '0054: % variante(s) necesitan tasa USD->BOB y no hay ninguna publicada', needs_fx;
    END IF;
    DELETE FROM mig0054 WHERE mode IS NULL AND cost_currency = 'BOB';
  END IF;

  -- BOB cost -> USD rounded up to 10 decimals, with integer division like divideDecimalCeil.
  WITH cost AS (
    SELECT m.id,
           CASE WHEN m.cost_amount IS NULL THEN NULL
                WHEN m.cost_currency = 'USD' THEN m.cost_amount
                ELSE div(m.cost_amount * 10000000000000000 + fx * 1000000 - 1, fx * 1000000) * 0.0000000001
           END AS usd
      FROM mig0054 m WHERE m.mode IS NULL
  )
  UPDATE mig0054 m SET
    c_price = CASE WHEN m.c_mode = 'manual' THEN m.c_amt ELSE round(cost.usd * (1 + m.c_pct / 100), 2) END,
    r_price = CASE WHEN m.r_mode = 'manual' THEN m.r_amt ELSE round(cost.usd * (1 + m.r_pct / 100), 2) END
    FROM cost WHERE cost.id = m.id;

  UPDATE mig0054 SET mode = 'manual', base = least(c_price, r_price) WHERE mode IS NULL;
  UPDATE mig0054 SET
    c_new = CASE WHEN c_price = base THEN 0 WHEN base = 0 THEN 1001 ELSE round((c_price - base) * 100 / base, 4) END,
    r_new = CASE WHEN r_price = base THEN 0 WHEN base = 0 THEN 1001 ELSE round((r_price - base) * 100 / base, 4) END
   WHERE mode = 'manual';
  -- Guards against rounding a ratio barely above 11x down to 1000.
  UPDATE mig0054 SET c_new = 1001 WHERE mode = 'manual' AND greatest(c_price, r_price) > base * 11;

  SELECT count(*) INTO invalid FROM mig0054 WHERE NOT gone AND greatest(c_new, r_new) > 1000;
  IF invalid > 0 THEN
    RAISE EXCEPTION '0054: % variante(s) con precios que no entran en 0-1000%% sobre la base', invalid;
  END IF;
  DELETE FROM mig0054 WHERE greatest(c_new, r_new) > 1000;

  UPDATE product_variants v SET
    price_base_mode = m.mode,
    price_base_usd = m.base,
    markup_bolivia_client_pct = m.c_new,
    markup_foreign_client_pct = m.c_new,
    markup_bolivia_reseller_pct = m.r_new,
    markup_foreign_reseller_pct = m.r_new
    FROM mig0054 m WHERE m.id = v.id;

  DROP TABLE mig0054;
END $$;

ALTER TABLE product_variants
  DROP CONSTRAINT IF EXISTS ck_price_base,
  ADD CONSTRAINT ck_price_base CHECK (
    (price_base_mode = 'manual' AND (price_base_usd IS NULL OR price_base_usd >= 0))
    OR (price_base_mode = 'derived' AND price_base_usd IS NULL)
  ),
  DROP CONSTRAINT IF EXISTS ck_price_markups,
  ADD CONSTRAINT ck_price_markups CHECK (
    markup_bolivia_client_pct BETWEEN 0 AND 1000
    AND markup_bolivia_reseller_pct BETWEEN 0 AND 1000
    AND markup_foreign_client_pct BETWEEN 0 AND 1000
    AND markup_foreign_reseller_pct BETWEEN 0 AND 1000
  );

-- Nullable for orders created before regions existed.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS price_region text;
ALTER TABLE orders
  DROP CONSTRAINT IF EXISTS ck_orders_price_region,
  ADD CONSTRAINT ck_orders_price_region CHECK (price_region IS NULL OR price_region IN ('bolivia', 'foreign'));

-- migrate:down

-- Discards prices written only in these columns; the legacy columns were never modified here.
ALTER TABLE orders
  DROP CONSTRAINT IF EXISTS ck_orders_price_region,
  DROP COLUMN IF EXISTS price_region;
ALTER TABLE product_variants
  DROP CONSTRAINT IF EXISTS ck_price_markups,
  DROP CONSTRAINT IF EXISTS ck_price_base,
  DROP COLUMN IF EXISTS markup_foreign_reseller_pct,
  DROP COLUMN IF EXISTS markup_foreign_client_pct,
  DROP COLUMN IF EXISTS markup_bolivia_reseller_pct,
  DROP COLUMN IF EXISTS markup_bolivia_client_pct,
  DROP COLUMN IF EXISTS price_base_usd,
  DROP COLUMN IF EXISTS price_base_mode;
