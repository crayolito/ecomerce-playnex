-- Cuenta del cliente — tokens de verificación de correo y recuperación (0010).
-- Aditiva: crea user_tokens + purga. No toca tablas existentes.
-- Requiere PostgreSQL 18 (uuidv7()), igual que 0001/0002.

-- migrate:up

CREATE TABLE user_tokens (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id        uuid NOT NULL REFERENCES users(id),
  purpose        text NOT NULL CHECK (purpose IN ('email_verify', 'password_reset')),
  token_hash     bytea NOT NULL,
  expires_at     timestamptz NOT NULL,
  consumed_at    timestamptz,
  invalidated_at timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_user_tokens_terminal_exclusive
    CHECK (consumed_at IS NULL OR invalidated_at IS NULL),
  CONSTRAINT ck_user_tokens_consumed_after_created
    CHECK (consumed_at IS NULL OR consumed_at >= created_at),
  CONSTRAINT ck_user_tokens_invalidated_after_created
    CHECK (invalidated_at IS NULL OR invalidated_at >= created_at)
);

CREATE UNIQUE INDEX uq_user_tokens_token_hash ON user_tokens (token_hash);
CREATE UNIQUE INDEX uq_user_tokens_one_pending
  ON user_tokens (user_id, purpose)
  WHERE consumed_at IS NULL AND invalidated_at IS NULL;
CREATE INDEX ix_user_tokens_user_purpose ON user_tokens (user_id, purpose, created_at DESC);
CREATE INDEX ix_user_tokens_expires_at ON user_tokens (expires_at) WHERE consumed_at IS NULL;

CREATE OR REPLACE FUNCTION purge_expired_user_tokens()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_count integer;
BEGIN
  DELETE FROM user_tokens
  WHERE (consumed_at IS NOT NULL AND consumed_at < now() - interval '90 days')
     OR (invalidated_at IS NOT NULL AND invalidated_at < now() - interval '30 days')
     OR (consumed_at IS NULL AND invalidated_at IS NULL AND expires_at < now() - interval '30 days');
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION purge_expired_user_tokens() FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE user_tokens TO playnex_app_prod;
    REVOKE DELETE, TRUNCATE ON TABLE user_tokens FROM playnex_app_prod;
    GRANT EXECUTE ON FUNCTION purge_expired_user_tokens() TO playnex_app_prod;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE user_tokens TO playnex_app_qa;
    REVOKE DELETE, TRUNCATE ON TABLE user_tokens FROM playnex_app_qa;
    GRANT EXECUTE ON FUNCTION purge_expired_user_tokens() TO playnex_app_qa;
  END IF;
END $$;

-- migrate:down

DROP FUNCTION IF EXISTS purge_expired_user_tokens();
DROP TABLE IF EXISTS user_tokens;
