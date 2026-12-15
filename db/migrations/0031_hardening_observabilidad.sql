-- migrate:up
-- Hardening observabilidad: correlación en la auditoría. Compatible con 0030
-- (pago tardío), que agrega la misma columna con IF NOT EXISTS.
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS correlation_id text;
CREATE INDEX IF NOT EXISTS ix_audit_correlation
  ON audit_log (correlation_id) WHERE correlation_id IS NOT NULL;

-- migrate:down
DROP INDEX IF EXISTS ix_audit_correlation;
DO $$
BEGIN
  -- Si 0030 está aplicada, la columna también es de ella; su down la elimina.
  IF EXISTS (SELECT 1 FROM schema_migrations WHERE version = '0030') THEN
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM audit_log WHERE correlation_id IS NOT NULL) THEN
    RAISE EXCEPTION 'down 0031_hardening_observabilidad abortado: existe auditoría correlacionada; preservar la evidencia';
  END IF;
  ALTER TABLE audit_log DROP COLUMN IF EXISTS correlation_id;
END $$;
