-- migrate:up
-- Nullable for legacy/provider products; manual product types are set explicitly.
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS manual_fulfillment_type text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'ck_products_manual_fulfillment_type'
       AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT ck_products_manual_fulfillment_type
      CHECK (
        manual_fulfillment_type IS NULL
        OR manual_fulfillment_type IN ('account_pool', 'code_pool', 'manual_topup')
      );
  END IF;
END $$;

-- migrate:down
-- Intentionally retain the column and its values; dropping it could erase product type data.
SELECT 1;
