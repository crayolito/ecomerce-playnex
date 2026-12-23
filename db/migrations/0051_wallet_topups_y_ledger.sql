-- migrate:up

-- recarga-billetera-binance (etapa A): recargas de billetera con Binance SAPI
-- y asiento `topup_credit` en el ledger append-only (saldo en BOB).
CREATE TABLE IF NOT EXISTS wallet_topups (
  id uuid NOT NULL DEFAULT uuidv7() PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  amount_bob numeric(14,2) NOT NULL CHECK (amount_bob > 0),
  base_usdt numeric(14,2) NOT NULL CHECK (base_usdt > 0),
  amount_usdt_expected numeric(20,8) NOT NULL CHECK (amount_usdt_expected > 0),
  fx_rate_to_bob numeric(20,8) NOT NULL CHECK (fx_rate_to_bob > 0),
  note_code text NOT NULL,
  status text NOT NULL DEFAULT 'created',
  provider_ref text,
  token_hash text NOT NULL UNIQUE,
  raw_confirmation jsonb,
  failure_reason text,
  review_reason text,
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz,
  created_ip inet,
  expires_at timestamptz NOT NULL,
  confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_wallet_topups_note_code_format
    CHECK (note_code ~ '^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{5}$'),
  CONSTRAINT ck_wallet_topups_status CHECK (status IN (
    'created', 'pending', 'confirmed', 'late_confirmed',
    'expired', 'mismatch', 'review', 'rejected'
  )),
  CONSTRAINT ck_wallet_topups_confirmed CHECK (
    status NOT IN ('confirmed', 'late_confirmed')
    OR (confirmed_at IS NOT NULL AND provider_ref IS NOT NULL)
  ),
  CONSTRAINT ck_wallet_topups_review CHECK (
    status <> 'review'
    OR (review_reason IS NOT NULL AND btrim(review_reason) <> '')
  ),
  CONSTRAINT ck_wallet_topups_mismatch CHECK (
    status <> 'mismatch'
    OR (failure_reason IS NOT NULL AND btrim(failure_reason) <> '')
  ),
  CONSTRAINT ck_wallet_topups_rejected CHECK (
    status <> 'rejected'
    OR (failure_reason IS NOT NULL AND btrim(failure_reason) <> '')
  ),
  CONSTRAINT ck_wallet_topups_reviewed CHECK (
    reviewed_by IS NULL
    OR status IN ('confirmed', 'late_confirmed', 'rejected')
  )
);

-- Una sola recarga abierta por usuario (incluye la que espera revisión).
CREATE UNIQUE INDEX IF NOT EXISTS uq_wallet_topups_one_open
  ON wallet_topups (user_id)
  WHERE status IN ('created', 'pending', 'review');

-- transactionId de Binance: idempotencia y no reutilización entre recargas.
CREATE UNIQUE INDEX IF NOT EXISTS uq_wallet_topups_provider_ref
  ON wallet_topups (provider_ref)
  WHERE provider_ref IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_wallet_topups_binance_match
  ON wallet_topups (amount_usdt_expected)
  WHERE status IN ('created', 'pending', 'expired');

CREATE INDEX IF NOT EXISTS ix_wallet_topups_user_created
  ON wallet_topups (user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_wallet_topups_updated_at ON wallet_topups;
CREATE TRIGGER trg_wallet_topups_updated_at
  BEFORE UPDATE ON wallet_topups
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Ledger: asiento de acreditación de recarga (append-only no cambia).
ALTER TABLE wallet_ledger
  ADD COLUMN IF NOT EXISTS topup_id uuid REFERENCES wallet_topups(id);

ALTER TABLE wallet_ledger DROP CONSTRAINT IF EXISTS wallet_ledger_entry_type_check;
ALTER TABLE wallet_ledger
  ADD CONSTRAINT wallet_ledger_entry_type_check CHECK (entry_type IN (
    'refund_credit', 'purchase_debit', 'purchase_reversal',
    'admin_adjustment', 'topup_credit'
  ));

ALTER TABLE wallet_ledger DROP CONSTRAINT IF EXISTS ck_ledger_sign;
ALTER TABLE wallet_ledger
  ADD CONSTRAINT ck_ledger_sign CHECK (
    (entry_type IN ('refund_credit', 'purchase_reversal', 'topup_credit') AND amount > 0)
    OR (entry_type = 'purchase_debit' AND amount < 0)
    OR entry_type = 'admin_adjustment'
  );

ALTER TABLE wallet_ledger DROP CONSTRAINT IF EXISTS ck_ledger_refs;
ALTER TABLE wallet_ledger
  ADD CONSTRAINT ck_ledger_refs CHECK (
    (entry_type <> 'refund_credit' OR refund_id IS NOT NULL)
    AND (entry_type NOT IN ('purchase_debit', 'purchase_reversal') OR payment_id IS NOT NULL)
    AND (entry_type <> 'topup_credit' OR topup_id IS NOT NULL)
    AND (entry_type <> 'admin_adjustment' OR (note IS NOT NULL AND created_by IS NOT NULL))
  );

-- Una recarga acredita UNA sola vez.
CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_one_credit_per_topup
  ON wallet_ledger (topup_id)
  WHERE entry_type = 'topup_credit';

-- migrate:down
-- Guardia: down no borra recargas ni créditos de recarga existentes.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM wallet_topups LIMIT 1)
     OR EXISTS (SELECT 1 FROM wallet_ledger WHERE topup_id IS NOT NULL LIMIT 1) THEN
    RAISE EXCEPTION 'down 0051_wallet_topups_y_ledger abortado: existen recargas o créditos de recarga; resolver antes';
  END IF;
END $$;

DROP INDEX IF EXISTS uq_ledger_one_credit_per_topup;

ALTER TABLE wallet_ledger DROP CONSTRAINT IF EXISTS ck_ledger_refs;
ALTER TABLE wallet_ledger
  ADD CONSTRAINT ck_ledger_refs CHECK (
    (entry_type <> 'refund_credit' OR refund_id IS NOT NULL)
    AND (entry_type NOT IN ('purchase_debit', 'purchase_reversal') OR payment_id IS NOT NULL)
    AND (entry_type <> 'admin_adjustment' OR (note IS NOT NULL AND created_by IS NOT NULL))
  );

ALTER TABLE wallet_ledger DROP CONSTRAINT IF EXISTS ck_ledger_sign;
ALTER TABLE wallet_ledger
  ADD CONSTRAINT ck_ledger_sign CHECK (
    (entry_type IN ('refund_credit', 'purchase_reversal') AND amount > 0)
    OR (entry_type = 'purchase_debit' AND amount < 0)
    OR entry_type = 'admin_adjustment'
  );

ALTER TABLE wallet_ledger DROP CONSTRAINT IF EXISTS wallet_ledger_entry_type_check;
ALTER TABLE wallet_ledger
  ADD CONSTRAINT wallet_ledger_entry_type_check CHECK (entry_type IN (
    'refund_credit', 'purchase_debit', 'purchase_reversal', 'admin_adjustment'
  ));

ALTER TABLE wallet_ledger DROP COLUMN IF EXISTS topup_id;

DROP TRIGGER IF EXISTS trg_wallet_topups_updated_at ON wallet_topups;
DROP INDEX IF EXISTS ix_wallet_topups_user_created;
DROP INDEX IF EXISTS ix_wallet_topups_binance_match;
DROP INDEX IF EXISTS uq_wallet_topups_provider_ref;
DROP INDEX IF EXISTS uq_wallet_topups_one_open;
DROP TABLE IF EXISTS wallet_topups;
