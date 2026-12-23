-- migrate:up

-- binance-sapi-cobro-unico: monto único + código de nota por pago Binance y
-- estado/rate guard de la sincronización SAPI (60 llamadas/min por cuenta).
ALTER TABLE payments ADD COLUMN IF NOT EXISTS note_code text;

ALTER TABLE payments DROP CONSTRAINT IF EXISTS ck_payments_note_code_format;
ALTER TABLE payments
  ADD CONSTRAINT ck_payments_note_code_format
  CHECK (note_code IS NULL OR note_code ~ '^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{5}$');

CREATE INDEX IF NOT EXISTS ix_payments_binance_sapi_match
  ON payments (amount_expected)
  WHERE method_code = 'binance_pay' AND note_code IS NOT NULL;

CREATE TABLE IF NOT EXISTS binance_sapi_sync_state (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  last_success_at timestamptz,
  last_attempt_at timestamptz,
  window_started_at timestamptz,
  calls_in_window integer NOT NULL DEFAULT 0 CHECK (calls_in_window >= 0),
  -- Hasta cuándo no se llama a Binance por un 429/418 con Retry-After.
  retry_after_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_binance_sapi_sync_window CHECK (
    (window_started_at IS NULL AND calls_in_window = 0)
    OR (window_started_at IS NOT NULL)
  )
);

INSERT INTO binance_sapi_sync_state (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

DROP TRIGGER IF EXISTS trg_binance_sapi_sync_state_updated_at ON binance_sapi_sync_state;
CREATE TRIGGER trg_binance_sapi_sync_state_updated_at
  BEFORE UPDATE ON binance_sapi_sync_state
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- TTL global de 15 min (decisión del dev): todos los métodos vencen juntos.
UPDATE store_settings SET reservation_ttl_minutes = 15 WHERE reservation_ttl_minutes <> 15;

-- migrate:down
-- Guardia: no borrar códigos de pagos Binance vivos (mismo criterio que 0042).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM payments WHERE note_code IS NOT NULL) THEN
    RAISE EXCEPTION 'down 0050_binance_sapi_cobro_unico abortado: existen pagos con note_code; esperar a que venzan o conciliar antes';
  END IF;
END $$;

DROP TRIGGER IF EXISTS trg_binance_sapi_sync_state_updated_at ON binance_sapi_sync_state;
DROP TABLE IF EXISTS binance_sapi_sync_state;
DROP INDEX IF EXISTS ix_payments_binance_sapi_match;
ALTER TABLE payments DROP CONSTRAINT IF EXISTS ck_payments_note_code_format;
ALTER TABLE payments DROP COLUMN IF EXISTS note_code;
