-- migrate:up
-- These tables were created by a role without default privileges for the
-- application role, so wallet top-ups, late payments and the Binance sync
-- could not read or write them. Keep the application role non-destructive.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE
      public.wallet_topups,
      public.payment_late_confirmations,
      public.binance_sapi_sync_state
    TO playnex_app_prod;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE
      public.wallet_topups,
      public.payment_late_confirmations,
      public.binance_sapi_sync_state
    TO playnex_app_qa;
  END IF;
END $$;

-- migrate:down
-- Intentionally irreversible: a role may already have these privileges via
-- another explicit grant. Revoking here could break an unrelated application path.
SELECT 1;
