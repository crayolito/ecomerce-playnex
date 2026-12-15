-- migrate:up
-- Hardening datos S2: la app no puede modificar el historial de migraciones.
-- Solo se revoca UPDATE (el pedido lo acota a UPDATE; INSERT queda como deuda
-- explícita para una unidad posterior). Idempotente: REVOKE sin privilegio es no-op.
DO $$
DECLARE
  app_role text;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'schema_migrations'
  ) THEN
    RETURN;
  END IF;

  FOREACH app_role IN ARRAY ARRAY['playnex_app_prod', 'playnex_app_qa']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = app_role) THEN
      EXECUTE format('REVOKE UPDATE ON TABLE public.schema_migrations FROM %I', app_role);
    END IF;
  END LOOP;
END $$;

-- migrate:down
-- Reversión de ACL (no de datos): restaura UPDATE a los roles app existentes.
-- No re-otorga DELETE/TRUNCATE ni toca las versiones registradas por dbmate.
DO $$
DECLARE
  app_role text;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'schema_migrations'
  ) THEN
    RETURN;
  END IF;

  FOREACH app_role IN ARRAY ARRAY['playnex_app_prod', 'playnex_app_qa']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = app_role) THEN
      EXECUTE format('GRANT UPDATE ON TABLE public.schema_migrations TO %I', app_role);
    END IF;
  END LOOP;
END $$;
