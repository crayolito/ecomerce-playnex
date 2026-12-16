-- Hardening de datos — almacén persistente de intentos fallidos de autenticación (0034).
-- Aditiva: crea auth_attempt_failures + purga de 24 h. No toca tablas existentes.
-- No guarda PII: solo scope, hash SHA-256 de la clave y timestamp del fallo.

-- migrate:up

CREATE TABLE IF NOT EXISTS auth_attempt_failures (
  id        bigserial PRIMARY KEY,
  scope     text NOT NULL,
  key_hash  bytea NOT NULL,
  failed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_auth_attempt_failures_scope
    CHECK (char_length(scope) BETWEEN 1 AND 64),
  CONSTRAINT ck_auth_attempt_failures_key_hash
    CHECK (octet_length(key_hash) = 32)
);

CREATE INDEX IF NOT EXISTS ix_auth_attempt_failures_scope_key_failed_at
  ON auth_attempt_failures (scope, key_hash, failed_at DESC);

CREATE OR REPLACE FUNCTION purge_expired_auth_attempts()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_count integer;
BEGIN
  DELETE FROM auth_attempt_failures
  WHERE failed_at < now() - interval '24 hours';
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION purge_expired_auth_attempts() FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT SELECT, INSERT ON TABLE auth_attempt_failures TO playnex_app_prod;
    REVOKE UPDATE, DELETE, TRUNCATE ON TABLE auth_attempt_failures FROM playnex_app_prod;
    GRANT USAGE, SELECT ON SEQUENCE auth_attempt_failures_id_seq TO playnex_app_prod;
    GRANT EXECUTE ON FUNCTION purge_expired_auth_attempts() TO playnex_app_prod;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT SELECT, INSERT ON TABLE auth_attempt_failures TO playnex_app_qa;
    REVOKE UPDATE, DELETE, TRUNCATE ON TABLE auth_attempt_failures FROM playnex_app_qa;
    GRANT USAGE, SELECT ON SEQUENCE auth_attempt_failures_id_seq TO playnex_app_qa;
    GRANT EXECUTE ON FUNCTION purge_expired_auth_attempts() TO playnex_app_qa;
  END IF;
END $$;

-- migrate:down

-- DESTRUCTIVO de datos transitorios: borra la tabla de intentos y su historial.
-- Requiere dump previo + OK explícito del dev y el código nuevo ya revertido;
-- no ejecutar en producción sin esa condición.
DROP FUNCTION IF EXISTS purge_expired_auth_attempts();
DROP TABLE IF EXISTS auth_attempt_failures;
