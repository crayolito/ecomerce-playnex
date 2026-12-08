-- migrate:up
-- Catálogo: 4 slots de precio (client/reseller × BOB/USD), cada uno manual|derived.
-- Aditivo: sin DROP de list_price ni unit_price(); no redefine la vista de disponibilidad.

ALTER TABLE product_variants
  ADD COLUMN price_client_bob_mode text NOT NULL DEFAULT 'manual',
  ADD COLUMN price_client_bob_amount numeric(14,2),
  ADD COLUMN price_client_bob_margin_pct numeric(8,4),
  ADD COLUMN price_client_usd_mode text NOT NULL DEFAULT 'manual',
  ADD COLUMN price_client_usd_amount numeric(14,2),
  ADD COLUMN price_client_usd_margin_pct numeric(8,4),
  ADD COLUMN price_reseller_bob_mode text NOT NULL DEFAULT 'manual',
  ADD COLUMN price_reseller_bob_amount numeric(14,2),
  ADD COLUMN price_reseller_bob_margin_pct numeric(8,4),
  ADD COLUMN price_reseller_usd_mode text NOT NULL DEFAULT 'manual',
  ADD COLUMN price_reseller_usd_amount numeric(14,2),
  ADD COLUMN price_reseller_usd_margin_pct numeric(8,4);

ALTER TABLE product_variants
  ADD CONSTRAINT ck_price_client_bob_mode
    CHECK (price_client_bob_mode IN ('manual', 'derived')),
  ADD CONSTRAINT ck_price_client_bob_amount
    CHECK (price_client_bob_amount IS NULL OR price_client_bob_amount >= 0),
  ADD CONSTRAINT ck_price_client_bob_margin
    CHECK (price_client_bob_margin_pct IS NULL OR price_client_bob_margin_pct >= 0),
  ADD CONSTRAINT ck_price_client_usd_mode
    CHECK (price_client_usd_mode IN ('manual', 'derived')),
  ADD CONSTRAINT ck_price_client_usd_amount
    CHECK (price_client_usd_amount IS NULL OR price_client_usd_amount >= 0),
  ADD CONSTRAINT ck_price_client_usd_margin
    CHECK (price_client_usd_margin_pct IS NULL OR price_client_usd_margin_pct >= 0),
  ADD CONSTRAINT ck_price_reseller_bob_mode
    CHECK (price_reseller_bob_mode IN ('manual', 'derived')),
  ADD CONSTRAINT ck_price_reseller_bob_amount
    CHECK (price_reseller_bob_amount IS NULL OR price_reseller_bob_amount >= 0),
  ADD CONSTRAINT ck_price_reseller_bob_margin
    CHECK (price_reseller_bob_margin_pct IS NULL OR price_reseller_bob_margin_pct >= 0),
  ADD CONSTRAINT ck_price_reseller_usd_mode
    CHECK (price_reseller_usd_mode IN ('manual', 'derived')),
  ADD CONSTRAINT ck_price_reseller_usd_amount
    CHECK (price_reseller_usd_amount IS NULL OR price_reseller_usd_amount >= 0),
  ADD CONSTRAINT ck_price_reseller_usd_margin
    CHECK (price_reseller_usd_margin_pct IS NULL OR price_reseller_usd_margin_pct >= 0);

-- Backfill BOB client+reseller en manual desde list_price (mismo valor; sin inventar descuento).
-- USD queda sin monto → incompleto hasta admin.
UPDATE product_variants
SET
  price_client_bob_mode = 'manual',
  price_client_bob_amount = list_price,
  price_reseller_bob_mode = 'manual',
  price_reseller_bob_amount = list_price
WHERE price_client_bob_amount IS NULL;

-- migrate:down

ALTER TABLE product_variants
  DROP CONSTRAINT IF EXISTS ck_price_client_bob_mode,
  DROP CONSTRAINT IF EXISTS ck_price_client_bob_amount,
  DROP CONSTRAINT IF EXISTS ck_price_client_bob_margin,
  DROP CONSTRAINT IF EXISTS ck_price_client_usd_mode,
  DROP CONSTRAINT IF EXISTS ck_price_client_usd_amount,
  DROP CONSTRAINT IF EXISTS ck_price_client_usd_margin,
  DROP CONSTRAINT IF EXISTS ck_price_reseller_bob_mode,
  DROP CONSTRAINT IF EXISTS ck_price_reseller_bob_amount,
  DROP CONSTRAINT IF EXISTS ck_price_reseller_bob_margin,
  DROP CONSTRAINT IF EXISTS ck_price_reseller_usd_mode,
  DROP CONSTRAINT IF EXISTS ck_price_reseller_usd_amount,
  DROP CONSTRAINT IF EXISTS ck_price_reseller_usd_margin;

ALTER TABLE product_variants
  DROP COLUMN IF EXISTS price_client_bob_mode,
  DROP COLUMN IF EXISTS price_client_bob_amount,
  DROP COLUMN IF EXISTS price_client_bob_margin_pct,
  DROP COLUMN IF EXISTS price_client_usd_mode,
  DROP COLUMN IF EXISTS price_client_usd_amount,
  DROP COLUMN IF EXISTS price_client_usd_margin_pct,
  DROP COLUMN IF EXISTS price_reseller_bob_mode,
  DROP COLUMN IF EXISTS price_reseller_bob_amount,
  DROP COLUMN IF EXISTS price_reseller_bob_margin_pct,
  DROP COLUMN IF EXISTS price_reseller_usd_mode,
  DROP COLUMN IF EXISTS price_reseller_usd_amount,
  DROP COLUMN IF EXISTS price_reseller_usd_margin_pct;
