-- migrate:up
-- Pagos: un pago abierto por pedido; una reversal por payment.
-- amount_bob permanece NOT NULL (no DROP NOT NULL).
-- Seed binance_pay.currency = USDT (etiqueta interna; pagos.currency = orders.currency = USD).
-- Snapshot Binance: raw_confirmation jsonb ya existe en baseline — sin columnas nuevas.

-- Idempotente: alinear etiqueta interna del método (spec); no editar 0001.
UPDATE payment_methods
SET currency = 'USDT'
WHERE code = 'binance_pay'
  AND currency IS DISTINCT FROM 'USDT';

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_one_open
  ON payments (order_id)
  WHERE status IN ('created', 'pending');

CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_one_reversal_per_payment
  ON wallet_ledger (payment_id)
  WHERE entry_type = 'purchase_reversal';

-- migrate:down

DROP INDEX IF EXISTS uq_ledger_one_reversal_per_payment;
DROP INDEX IF EXISTS uq_payments_one_open;

-- No revertimos currency del seed: USDT es la etiqueta canónica de la spec.
