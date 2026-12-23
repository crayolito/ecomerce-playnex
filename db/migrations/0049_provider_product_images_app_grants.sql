-- migrate:up
-- Image ingestion runs after the provider mirror transaction and needs this
-- table for its bounded read/write batch. Keep the application role non-destructive.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE public.provider_product_images TO playnex_app_prod;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE public.provider_product_images TO playnex_app_qa;
  END IF;
END $$;

-- migrate:down
-- Intentionally irreversible: a role may already have these privileges via
-- another explicit grant. Revoking here could break an unrelated application path.
SELECT 1;
