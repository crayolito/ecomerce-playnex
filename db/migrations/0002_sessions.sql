-- migrate:up

BEGIN;

CREATE TABLE sessions (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id       uuid NOT NULL REFERENCES users(id),
  token_hash    bytea NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at    timestamptz
);

CREATE UNIQUE INDEX uq_sessions_token_hash ON sessions (token_hash);
CREATE INDEX ix_sessions_user_active ON sessions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX ix_sessions_expires_at ON sessions (expires_at);

CREATE OR REPLACE FUNCTION purge_expired_sessions()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_count integer;
BEGIN
  DELETE FROM sessions
  WHERE (
      (revoked_at IS NOT NULL AND revoked_at < now() - interval '30 days')
      OR (expires_at < now() - interval '30 days')
    );
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION purge_expired_sessions() FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE sessions TO playnex_app_prod;
    REVOKE DELETE, TRUNCATE ON TABLE sessions FROM playnex_app_prod;
    GRANT EXECUTE ON FUNCTION purge_expired_sessions() TO playnex_app_prod;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE sessions TO playnex_app_qa;
    REVOKE DELETE, TRUNCATE ON TABLE sessions FROM playnex_app_qa;
    GRANT EXECUTE ON FUNCTION purge_expired_sessions() TO playnex_app_qa;
  END IF;
END $$;

COMMIT;

-- migrate:down

BEGIN;

DROP FUNCTION IF EXISTS purge_expired_sessions();
DROP TABLE IF EXISTS sessions;

COMMIT;
