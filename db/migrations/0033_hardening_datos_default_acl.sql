-- migrate:up
-- Hardening datos S3: ACL por defecto para tablas y secuencias futuras creadas
-- por el rol migrador en `public`. Solo SELECT/INSERT/UPDATE (tablas) y
-- USAGE/SELECT (secuencias); sin DELETE ni TRUNCATE. Los grants explícitos de
-- migraciones siguen siendo la única vía para habilitar DELETE.
-- Idempotente: REVOKE ALL + GRANT deja el mismo estado aunque se re-ejecute.
DO $$
DECLARE
  pair record;
BEGIN
  FOR pair IN
    SELECT migrator_role, app_role
    FROM (VALUES
      ('playnex_migrator_prod', 'playnex_app_prod'),
      ('playnex_migrator_qa', 'playnex_app_qa')
    ) AS t(migrator_role, app_role)
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = pair.migrator_role)
       AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = pair.app_role)
    THEN
      EXECUTE format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON TABLES FROM %I',
        pair.migrator_role, pair.app_role
      );
      EXECUTE format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO %I',
        pair.migrator_role, pair.app_role
      );
      EXECUTE format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I',
        pair.migrator_role, pair.app_role
      );
      EXECUTE format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO %I',
        pair.migrator_role, pair.app_role
      );
    END IF;
  END LOOP;
END $$;

-- migrate:down
-- No-op intencional: el ACL por defecto es hardening persistente y no se
-- re-amplía el privilegio (DELETE/TRUNCATE) al revertir. Para revertir de
-- verdad habría que decidir explícitamente un GRANT por defecto más amplio.
SELECT 1;
