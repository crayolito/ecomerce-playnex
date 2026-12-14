-- migrate:up

-- Bandeja de soporte (specs/admin-soporte T3): orden keyset created_at DESC,
-- id DESC para paginar sin Sort sobre el volumen total. Sin backfill.
CREATE INDEX IF NOT EXISTS ix_conversations_admin_keyset
  ON conversations (created_at DESC, id DESC);

-- migrate:down

DROP INDEX IF EXISTS ix_conversations_admin_keyset;
