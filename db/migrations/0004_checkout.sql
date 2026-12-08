-- migrate:up
-- Checkout: moneda BOB|USD, audience, FX congelado, idempotency_keys, índices.
-- Aditivo: sin DROP de columnas legado en order_items.
-- Go-live: exige al menos una tasa USD→BOB en exchange_rates (FAIL si falta).

-- Moneda: reemplaza CHECK baseline (solo BOB).
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_currency_check;
ALTER TABLE orders DROP CONSTRAINT IF EXISTS ck_orders_currency;
ALTER TABLE orders
  ADD CONSTRAINT ck_orders_currency CHECK (currency IN ('BOB', 'USD'));

-- Audience de precio (client|reseller). Sin default permanente: backfill + NOT NULL.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS price_audience text;
UPDATE orders SET price_audience = 'client' WHERE price_audience IS NULL;
ALTER TABLE orders ALTER COLUMN price_audience SET NOT NULL;
ALTER TABLE orders DROP CONSTRAINT IF EXISTS ck_orders_price_audience;
ALTER TABLE orders
  ADD CONSTRAINT ck_orders_price_audience
    CHECK (price_audience IN ('client', 'reseller'));

-- FX congelado SIEMPRE (también pedidos BOB). Backfill última tasa o FAIL.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS fx_rate_to_bob numeric(14, 6);

DO $$
DECLARE
  v_rate numeric(14, 6);
BEGIN
  SELECT rate
    INTO v_rate
  FROM exchange_rates
  WHERE base_currency = 'USD'
    AND quote_currency = 'BOB'
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_rate IS NULL OR v_rate <= 0 THEN
    RAISE EXCEPTION
      '0004_checkout: falta tasa USD→BOB vigente en exchange_rates (cargar antes de migrate)';
  END IF;

  UPDATE orders
  SET fx_rate_to_bob = v_rate
  WHERE fx_rate_to_bob IS NULL;
END $$;

ALTER TABLE orders ALTER COLUMN fx_rate_to_bob SET NOT NULL;
ALTER TABLE orders DROP CONSTRAINT IF EXISTS ck_orders_fx_rate_to_bob;
ALTER TABLE orders
  ADD CONSTRAINT ck_orders_fx_rate_to_bob CHECK (fx_rate_to_bob > 0);

CREATE INDEX IF NOT EXISTS ix_orders_guest_email
  ON orders (guest_email)
  WHERE guest_email IS NOT NULL;

-- Una sola conversación abierta de order_issue por pedido.
CREATE UNIQUE INDEX IF NOT EXISTS uq_conversations_one_open_order_issue
  ON conversations (order_id)
  WHERE status = 'open'
    AND topic = 'order_issue'
    AND order_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS idempotency_keys (
  scope         text NOT NULL,
  key           text NOT NULL,
  request_hash  bytea NOT NULL,
  response      jsonb NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  PRIMARY KEY (scope, key)
);

CREATE INDEX IF NOT EXISTS ix_idempotency_keys_expires_at
  ON idempotency_keys (expires_at);

-- Retención / cleanup: DELETE permitido en esta tabla (allowlist de borrado).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    EXECUTE 'GRANT DELETE ON idempotency_keys TO playnex_app_prod';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    EXECUTE 'GRANT DELETE ON idempotency_keys TO playnex_app_qa';
  END IF;
END $$;

-- migrate:down

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    EXECUTE 'REVOKE DELETE ON idempotency_keys FROM playnex_app_prod';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    EXECUTE 'REVOKE DELETE ON idempotency_keys FROM playnex_app_qa';
  END IF;
END $$;

DROP TABLE IF EXISTS idempotency_keys;

DROP INDEX IF EXISTS uq_conversations_one_open_order_issue;
DROP INDEX IF EXISTS ix_orders_guest_email;

ALTER TABLE orders DROP CONSTRAINT IF EXISTS ck_orders_fx_rate_to_bob;
ALTER TABLE orders DROP COLUMN IF EXISTS fx_rate_to_bob;

ALTER TABLE orders DROP CONSTRAINT IF EXISTS ck_orders_price_audience;
ALTER TABLE orders DROP COLUMN IF EXISTS price_audience;

ALTER TABLE orders DROP CONSTRAINT IF EXISTS ck_orders_currency;
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_currency_check;
ALTER TABLE orders
  ADD CONSTRAINT orders_currency_check CHECK (currency = 'BOB');
