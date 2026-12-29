-- migrate:up

-- precios-region-entrega-billetera-usd (S9): the wallet balance moves to USD.
-- Legacy BOB columns and ledger rows stay frozen as history.
-- Existing table-level grants already cover the new columns.
LOCK TABLE refunds, wallets, wallet_ledger IN ACCESS EXCLUSIVE MODE;

ALTER TABLE wallets ADD COLUMN IF NOT EXISTS balance_usd numeric(14,2) NOT NULL DEFAULT 0;
ALTER TABLE wallets DROP CONSTRAINT IF EXISTS wallets_balance_usd_check;
ALTER TABLE wallets ADD CONSTRAINT wallets_balance_usd_check CHECK (balance_usd >= 0);

ALTER TABLE wallet_ledger
  ALTER COLUMN amount DROP NOT NULL,
  ALTER COLUMN balance_after DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS amount_usd numeric(14,2),
  ADD COLUMN IF NOT EXISTS balance_after_usd numeric(14,2),
  ADD COLUMN IF NOT EXISTS conversion_source_bob numeric(14,2),
  ADD COLUMN IF NOT EXISTS conversion_fx_rate numeric(14,6);

ALTER TABLE wallet_ledger DROP CONSTRAINT IF EXISTS wallet_ledger_entry_type_check;
ALTER TABLE wallet_ledger
  ADD CONSTRAINT wallet_ledger_entry_type_check CHECK (entry_type IN (
    'refund_credit', 'purchase_debit', 'purchase_reversal',
    'admin_adjustment', 'topup_credit', 'currency_conversion'
  ));

ALTER TABLE wallet_ledger DROP CONSTRAINT IF EXISTS wallet_ledger_amount_usd_check;
ALTER TABLE wallet_ledger
  ADD CONSTRAINT wallet_ledger_amount_usd_check CHECK (amount_usd <> 0);

ALTER TABLE wallet_ledger DROP CONSTRAINT IF EXISTS ck_ledger_currency;
ALTER TABLE wallet_ledger
  ADD CONSTRAINT ck_ledger_currency CHECK (
    (amount IS NOT NULL AND balance_after IS NOT NULL
      AND amount_usd IS NULL AND balance_after_usd IS NULL
      AND entry_type <> 'currency_conversion')
    OR
    (amount_usd IS NOT NULL AND balance_after_usd IS NOT NULL
      AND balance_after_usd >= 0
      AND amount IS NULL AND balance_after IS NULL)
  );

ALTER TABLE wallet_ledger DROP CONSTRAINT IF EXISTS ck_ledger_conversion;
ALTER TABLE wallet_ledger
  ADD CONSTRAINT ck_ledger_conversion CHECK (
    (entry_type = 'currency_conversion'
      AND conversion_source_bob IS NOT NULL AND conversion_source_bob > 0
      AND conversion_fx_rate IS NOT NULL AND conversion_fx_rate > 0)
    OR
    (entry_type <> 'currency_conversion'
      AND conversion_source_bob IS NULL AND conversion_fx_rate IS NULL)
  );

ALTER TABLE wallet_ledger DROP CONSTRAINT IF EXISTS ck_ledger_sign;
ALTER TABLE wallet_ledger
  ADD CONSTRAINT ck_ledger_sign CHECK (
    (entry_type IN ('refund_credit', 'purchase_reversal', 'topup_credit', 'currency_conversion')
      AND COALESCE(amount_usd, amount) > 0)
    OR (entry_type = 'purchase_debit' AND COALESCE(amount_usd, amount) < 0)
    OR entry_type = 'admin_adjustment'
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_one_conversion_per_wallet
  ON wallet_ledger (user_id)
  WHERE entry_type = 'currency_conversion';

ALTER TABLE refunds ADD COLUMN IF NOT EXISTS amount_usd numeric(14,2);
ALTER TABLE refunds DROP CONSTRAINT IF EXISTS refunds_amount_usd_check;
ALTER TABLE refunds ADD CONSTRAINT refunds_amount_usd_check CHECK (amount_usd > 0);

-- The conversion runs through the same trigger; the guard below closes it afterwards.
CREATE OR REPLACE FUNCTION public.wallet_apply_entry() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE new_balance numeric;
BEGIN
  IF NEW.amount IS NOT NULL OR NEW.balance_after IS NOT NULL OR NEW.amount_usd IS NULL THEN
    RAISE EXCEPTION 'la billetera opera en USD: los movimientos en Bs ya no se aceptan';
  END IF;
  UPDATE wallets SET balance_usd = balance_usd + NEW.amount_usd
   WHERE user_id = NEW.user_id
   RETURNING balance_usd INTO new_balance;  -- CHECK (balance_usd >= 0) stops overdrafts
  IF NOT FOUND THEN
    RAISE EXCEPTION 'la billetera de % no existe', NEW.user_id;
  END IF;
  NEW.balance_after_usd := new_balance;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_wallet_ledger_block_conversion ON wallet_ledger;

DO $$
DECLARE
  fx numeric;
  bob_before numeric;
  usd_expected numeric;
  bob_converted numeric;
  usd_converted numeric;
  tolerance numeric;
BEGIN
  IF EXISTS (
    SELECT 1 FROM wallets w
    LEFT JOIN (SELECT user_id, sum(amount) AS total FROM wallet_ledger GROUP BY user_id) l
      ON l.user_id = w.user_id
    WHERE w.balance <> COALESCE(l.total, 0)
  ) THEN
    RAISE EXCEPTION '0053_wallet_usd abortada: hay billeteras cuyo saldo Bs no cuadra con el ledger';
  END IF;

  SELECT COALESCE(sum(w.balance), 0) INTO bob_before
  FROM wallets w
  WHERE w.balance > 0 AND NOT EXISTS (
    SELECT 1 FROM wallet_ledger l WHERE l.user_id = w.user_id AND l.entry_type = 'currency_conversion'
  );

  IF bob_before > 0 THEN
    SELECT rate INTO fx FROM exchange_rates
    WHERE base_currency = 'USD' AND quote_currency = 'BOB'
    ORDER BY created_at DESC, id DESC
    LIMIT 1;
    IF fx IS NULL THEN
      RAISE EXCEPTION '0053_wallet_usd abortada: falta tasa USD→BOB para convertir saldos de billetera';
    END IF;

    -- round(numeric) is half away from zero; 0.01 floor keeps a positive balance alive.
    SELECT sum(GREATEST(round(w.balance / fx, 2), 0.01)), count(*) * 0.01
      INTO usd_expected, tolerance
    FROM wallets w
    WHERE w.balance > 0 AND NOT EXISTS (
      SELECT 1 FROM wallet_ledger l WHERE l.user_id = w.user_id AND l.entry_type = 'currency_conversion'
    );

    WITH inserted AS (
      INSERT INTO wallet_ledger (
        user_id, entry_type, amount_usd, conversion_source_bob, conversion_fx_rate, idempotency_key, note
      )
      SELECT w.user_id, 'currency_conversion', GREATEST(round(w.balance / fx, 2), 0.01),
             w.balance, fx, 'conversion:' || w.user_id,
             'Bs ' || w.balance::text || ' a ' || trim_scale(fx)::text || ' Bs por USD'
      FROM wallets w
      WHERE w.balance > 0 AND NOT EXISTS (
        SELECT 1 FROM wallet_ledger l WHERE l.user_id = w.user_id AND l.entry_type = 'currency_conversion'
      )
      ORDER BY w.user_id
      RETURNING conversion_source_bob, amount_usd
    )
    SELECT sum(conversion_source_bob), sum(amount_usd) INTO bob_converted, usd_converted FROM inserted;

    IF bob_converted IS DISTINCT FROM bob_before
       OR usd_converted IS DISTINCT FROM usd_expected
       OR abs(usd_converted - bob_before / fx) > tolerance THEN
      RAISE EXCEPTION '0053_wallet_usd abortada: la conciliación de la conversión no cuadra';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM wallets w
    LEFT JOIN (SELECT user_id, sum(amount_usd) AS total FROM wallet_ledger GROUP BY user_id) l
      ON l.user_id = w.user_id
    WHERE w.balance_usd <> COALESCE(l.total, 0)
  ) THEN
    RAISE EXCEPTION '0053_wallet_usd abortada: hay billeteras cuyo saldo USD no cuadra con el ledger';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.wallet_block_conversion() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION 'la conversion de saldos a USD ya se realizo';
END $$;

CREATE TRIGGER trg_wallet_ledger_block_conversion
  BEFORE INSERT ON wallet_ledger
  FOR EACH ROW WHEN (NEW.entry_type = 'currency_conversion')
  EXECUTE FUNCTION public.wallet_block_conversion();

-- Open refunds get the same amount_usd that src/features/payments/lib/refund-*.ts computes.
-- Works in integer cents: div(2*a*b + d, 2*d) is exact half-up division.
-- Rows without order_item_id are skipped: any UPDATE would violate ck_refund_item_not_null.
WITH scoped AS (
  SELECT DISTINCT r.payment_id, o.id AS order_id, o.total * 100 AS paid_usd, p.amount_bob * 100 AS paid_bob
  FROM refunds r
  JOIN orders o ON o.id = r.order_id
  JOIN payments p ON p.id = r.payment_id
  WHERE r.amount_usd IS NULL AND r.status IN ('requested', 'approved')
    AND r.order_item_id IS NOT NULL AND o.currency = 'USD'
),
lines AS (
  SELECT s.payment_id, s.paid_usd, s.paid_bob, oi.id AS item_id,
         oi.line_total * 100 AS w_usd,
         round(oi.line_total * o.fx_rate_to_bob, 2) * 100 AS w_bob,
         sum(oi.line_total * 100) OVER w AS t_usd,
         sum(round(oi.line_total * o.fx_rate_to_bob, 2) * 100) OVER w AS t_bob,
         row_number() OVER (PARTITION BY s.payment_id ORDER BY oi.created_at, oi.id) AS n,
         count(*) OVER w AS cnt
  FROM scoped s
  JOIN orders o ON o.id = s.order_id
  JOIN order_items oi ON oi.order_id = s.order_id
  WINDOW w AS (PARTITION BY s.payment_id)
),
raw AS (
  SELECT *,
         CASE WHEN n < cnt THEN div(2 * paid_usd * w_usd + t_usd, 2 * t_usd) ELSE 0 END AS raw_usd,
         CASE WHEN n < cnt THEN div(2 * paid_bob * w_bob + t_bob, 2 * t_bob) ELSE 0 END AS raw_bob
  FROM lines
  WHERE t_usd > 0 AND t_bob > 0
),
shares AS (
  SELECT *,
         LEAST(raw_usd, GREATEST(paid_usd - (sum(raw_usd) OVER o - raw_usd), 0)) AS head_usd,
         sum(raw_usd) OVER (PARTITION BY payment_id) AS sum_usd,
         sum(raw_bob) OVER (PARTITION BY payment_id) AS sum_bob
  FROM raw
  WINDOW o AS (PARTITION BY payment_id ORDER BY n ROWS UNBOUNDED PRECEDING)
),
computed AS (
  SELECT r.id,
    CASE
      WHEN o.currency = 'BOB' THEN round(r.amount_bob / o.fx_rate_to_bob, 2)
      WHEN base.line_bob > 0 THEN div(2 * base.line_usd * (r.amount_bob * 100) + base.line_bob, 2 * base.line_bob) / 100
      WHEN p.amount_bob > 0 THEN div(2 * (o.total * 100) * (r.amount_bob * 100) + p.amount_bob * 100, 2 * (p.amount_bob * 100)) / 100
      ELSE round(r.amount_bob / o.fx_rate_to_bob, 2)
    END AS usd
  FROM refunds r
  JOIN orders o ON o.id = r.order_id
  JOIN payments p ON p.id = r.payment_id
  LEFT JOIN shares s ON s.payment_id = r.payment_id AND s.item_id = r.order_item_id
  CROSS JOIN LATERAL (
    SELECT CASE WHEN s.n = s.cnt THEN GREATEST(s.paid_usd - s.sum_usd, 0) ELSE s.head_usd END AS line_usd,
           CASE WHEN s.n = s.cnt THEN s.paid_bob - s.sum_bob ELSE s.raw_bob END AS line_bob
  ) base
  WHERE r.amount_usd IS NULL AND r.status IN ('requested', 'approved') AND r.order_item_id IS NOT NULL
)
UPDATE refunds r
SET amount_usd = GREATEST(c.usd, 0.01)
FROM computed c
WHERE r.id = c.id;

-- migrate:down

LOCK TABLE refunds, wallets, wallet_ledger IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM wallet_ledger WHERE amount_usd IS NOT NULL AND entry_type <> 'currency_conversion')
     OR EXISTS (
       SELECT 1 FROM wallets w
       LEFT JOIN wallet_ledger l ON l.user_id = w.user_id AND l.entry_type = 'currency_conversion'
       WHERE w.balance_usd <> COALESCE(l.amount_usd, 0)
     ) THEN
    RAISE EXCEPTION 'down 0053_wallet_usd abortado: existen movimientos USD posteriores a la conversión';
  END IF;
END $$;

-- Only the conversion entries created by this migration are removed.
ALTER TABLE wallet_ledger DISABLE TRIGGER trg_wallet_ledger_append_only;
DELETE FROM wallet_ledger WHERE entry_type = 'currency_conversion';
ALTER TABLE wallet_ledger ENABLE TRIGGER trg_wallet_ledger_append_only;

DROP TRIGGER IF EXISTS trg_wallet_ledger_block_conversion ON wallet_ledger;
DROP FUNCTION IF EXISTS public.wallet_block_conversion();

CREATE OR REPLACE FUNCTION public.wallet_apply_entry() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE new_balance numeric;
BEGIN
  UPDATE wallets SET balance = balance + NEW.amount
   WHERE user_id = NEW.user_id
   RETURNING balance INTO new_balance;      -- el CHECK (balance >= 0) frena el sobregiro
  IF NOT FOUND THEN
    RAISE EXCEPTION 'la billetera de % no existe', NEW.user_id;
  END IF;
  NEW.balance_after := new_balance;
  RETURN NEW;
END $$;

DROP INDEX IF EXISTS uq_ledger_one_conversion_per_wallet;

ALTER TABLE wallet_ledger DROP CONSTRAINT IF EXISTS ck_ledger_sign;
ALTER TABLE wallet_ledger
  ADD CONSTRAINT ck_ledger_sign CHECK (
    (entry_type IN ('refund_credit', 'purchase_reversal', 'topup_credit') AND amount > 0)
    OR (entry_type = 'purchase_debit' AND amount < 0)
    OR entry_type = 'admin_adjustment'
  );

ALTER TABLE wallet_ledger DROP CONSTRAINT IF EXISTS wallet_ledger_entry_type_check;
ALTER TABLE wallet_ledger
  ADD CONSTRAINT wallet_ledger_entry_type_check CHECK (entry_type IN (
    'refund_credit', 'purchase_debit', 'purchase_reversal',
    'admin_adjustment', 'topup_credit'
  ));

ALTER TABLE wallet_ledger
  DROP CONSTRAINT IF EXISTS ck_ledger_conversion,
  DROP CONSTRAINT IF EXISTS ck_ledger_currency,
  DROP CONSTRAINT IF EXISTS wallet_ledger_amount_usd_check;
ALTER TABLE wallet_ledger
  DROP COLUMN IF EXISTS conversion_fx_rate,
  DROP COLUMN IF EXISTS conversion_source_bob,
  DROP COLUMN IF EXISTS balance_after_usd,
  DROP COLUMN IF EXISTS amount_usd;
ALTER TABLE wallet_ledger
  ALTER COLUMN amount SET NOT NULL,
  ALTER COLUMN balance_after SET NOT NULL;

ALTER TABLE refunds DROP CONSTRAINT IF EXISTS refunds_amount_usd_check;
ALTER TABLE refunds DROP COLUMN IF EXISTS amount_usd;

ALTER TABLE wallets DROP CONSTRAINT IF EXISTS wallets_balance_usd_check;
ALTER TABLE wallets DROP COLUMN IF EXISTS balance_usd;
