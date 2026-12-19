-- 0043_drop_unused_price_fns_and_columns.sql — Contract de funciones y columnas
-- legacy sin consumidores: unit_price(), list_price_from_cost(), product_variants.sku,
-- discount_starts_at, discount_ends_at y reseller_price_override.
-- provider_variants.image_hash NO se dropea: la consumen src/features/vemper/data/provider-images.ts.
-- DESTRUCTIVO: el up pierde los datos de esas columnas; requiere dump previo y OK del dev.

-- migrate:up

-- 1) Constraints dependientes de las columnas a soltar (sin CASCADE).
ALTER TABLE product_variants DROP CONSTRAINT IF EXISTS ck_variant_discount_window;
ALTER TABLE product_variants DROP CONSTRAINT IF EXISTS product_variants_reseller_price_override_check;

-- 2) Columnas sin consumidores.
ALTER TABLE product_variants
  DROP COLUMN IF EXISTS sku,
  DROP COLUMN IF EXISTS discount_starts_at,
  DROP COLUMN IF EXISTS discount_ends_at,
  DROP COLUMN IF EXISTS reseller_price_override;

-- 3) Funciones de precio legacy (firmas completas para no chocar con overloads).
DROP FUNCTION IF EXISTS public.unit_price(numeric, numeric, numeric, numeric, numeric, numeric);
DROP FUNCTION IF EXISTS public.list_price_from_cost(numeric, numeric, numeric, numeric);

-- migrate:down

-- 1) Restaurar columnas (nullable, sin default) y funciones con su cuerpo exacto.
ALTER TABLE product_variants
  ADD COLUMN IF NOT EXISTS sku text,
  ADD COLUMN IF NOT EXISTS discount_starts_at timestamptz,
  ADD COLUMN IF NOT EXISTS discount_ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS reseller_price_override numeric(14,2);

-- 2) Restaurar constraints dependientes como NOT VALID (sin escanear la tabla).
ALTER TABLE product_variants DROP CONSTRAINT IF EXISTS ck_variant_discount_window;
ALTER TABLE product_variants ADD CONSTRAINT ck_variant_discount_window CHECK (
  discount_starts_at IS NULL OR discount_ends_at IS NULL OR discount_ends_at > discount_starts_at
) NOT VALID;

ALTER TABLE product_variants DROP CONSTRAINT IF EXISTS product_variants_reseller_price_override_check;
ALTER TABLE product_variants ADD CONSTRAINT product_variants_reseller_price_override_check CHECK (
  reseller_price_override >= 0
) NOT VALID;

-- 3) Restaurar funciones legacy (dependen de round_up_to_step, que no se borra).
CREATE OR REPLACE FUNCTION public.list_price_from_cost(cost_usd numeric, usd_to_bob numeric, commission_pct numeric, step numeric) RETURNS numeric
    LANGUAGE sql IMMUTABLE
    AS $$
  SELECT round_up_to_step(cost_usd * usd_to_bob * (1 + commission_pct / 100), step)
$$;

CREATE OR REPLACE FUNCTION public.unit_price(list_price numeric, promo_pct numeric, reseller_pct numeric, cost_bob numeric, min_margin_pct numeric, step numeric) RETURNS numeric
    LANGUAGE sql IMMUTABLE
    AS $$
  SELECT greatest(
    round_up_to_step(list_price * (1 - coalesce(promo_pct, 0) / 100)
                               * (1 - coalesce(reseller_pct, 0) / 100), step),
    CASE WHEN cost_bob IS NULL THEN 0
         ELSE round_up_to_step(cost_bob * (1 + min_margin_pct / 100), step) END
  )
$$;
