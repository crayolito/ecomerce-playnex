-- migrate:up

-- catalogo-variante-costo-unico (S7): admin variants keep a single USD number, the cost.
-- final = round(cost * (1 + markup / 100), 2), so moving the base into the cost keeps every price.
-- Exception: a fixed base sold below its old cost, or below store_settings.min_margin_pct over it,
-- was blocked by the resolver. The old cost is gone, so it becomes sellable at that same price.
-- The overwritten cost is not stored anywhere: dump product_variants before deploying.
LOCK TABLE product_variants IN ACCESS EXCLUSIVE MODE;

DO $$
DECLARE
  converted integer;
  cost_changed integer;
BEGIN
  SELECT count(*),
         count(*) FILTER (WHERE cost_amount IS NOT NULL
                            AND (cost_currency <> 'USD' OR cost_amount <> price_base_usd))
    INTO converted, cost_changed
    FROM product_variants
   WHERE provider_variant_id IS NULL AND price_base_mode = 'manual' AND price_base_usd IS NOT NULL;

  -- Converted rows no longer match the filter, so a rerun changes nothing.
  UPDATE product_variants SET
    cost_amount = price_base_usd,
    cost_currency = 'USD',
    price_base_mode = 'derived',
    price_base_usd = NULL
   WHERE provider_variant_id IS NULL AND price_base_mode = 'manual' AND price_base_usd IS NOT NULL;

  RAISE NOTICE '0056: % variante(s) convertidas, % con un costo previo distinto', converted, cost_changed;
END $$;

-- migrate:down

-- Restores the fixed base and the prices. The cost overwritten by the up step is only recoverable
-- from the pre-deploy dump.
-- The cost pair is cleared on purpose: a fixed base with a cost is checked against
-- store_settings.min_margin_pct, and a cost equal to the base would block every markup below that
-- minimum. Without a cost there is no margin to check, so each variant stays sellable at the same
-- price. No amount is lost: the cleared cost is the restored base.
-- Admin variants that were already tied to a USD cost are indistinguishable and become fixed too,
-- at the same price. Costs with more than 2 decimals do not fit price_base_usd and stay derived.
UPDATE product_variants SET
  price_base_mode = 'manual',
  price_base_usd = cost_amount,
  cost_amount = NULL,
  cost_currency = NULL
 WHERE provider_variant_id IS NULL
   AND price_base_mode = 'derived'
   AND cost_currency = 'USD'
   AND cost_amount = round(cost_amount, 2);
