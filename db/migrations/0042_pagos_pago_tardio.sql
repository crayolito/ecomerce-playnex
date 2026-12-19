-- migrate:up

-- Pagos tardíos (specs/pagos-pago-tardio): registrar la confirmación que llega
-- sobre un pedido no pagable, con caso de conciliación admin y auditoría correlacionada.
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_status_check;
ALTER TABLE payments
  ADD CONSTRAINT payments_status_check
  CHECK (status IN ('created','pending','confirmed','failed','expired','mismatch','late_confirmed'));

ALTER TABLE payments DROP CONSTRAINT IF EXISTS ck_payment_late_confirmed;
ALTER TABLE payments
  ADD CONSTRAINT ck_payment_late_confirmed
  CHECK (status <> 'late_confirmed' OR (confirmed_at IS NOT NULL AND amount_received IS NOT NULL));

ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS correlation_id text;

CREATE TABLE IF NOT EXISTS payment_late_confirmations (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  payment_id uuid NOT NULL UNIQUE REFERENCES payments(id),
  order_id uuid NOT NULL REFERENCES orders(id),
  reason text NOT NULL CHECK (reason IN ('effective_expired','order_expired','order_cancelled','order_not_payable')),
  source text NOT NULL CHECK (source IN ('webhook','poll','admin_manual','wallet','internal')),
  correlation_id text NOT NULL CHECK (btrim(correlation_id) <> ''),
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open','resolved_fulfilled_manually','resolved_refunded_externally','resolved_discarded')),
  resolved_by uuid REFERENCES users(id),
  resolved_at timestamptz,
  resolution_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_late_resolution_consistent CHECK (
    (status = 'open' AND resolved_by IS NULL AND resolved_at IS NULL AND resolution_note IS NULL)
    OR (status <> 'open' AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL)
  ),
  CONSTRAINT ck_late_discard_note CHECK (
    status <> 'resolved_discarded'
    OR (resolution_note IS NOT NULL AND btrim(resolution_note) <> '')
  ),
  CONSTRAINT ck_late_note_len CHECK (resolution_note IS NULL OR char_length(resolution_note) <= 300)
);

CREATE INDEX IF NOT EXISTS ix_payment_late_open
  ON payment_late_confirmations (created_at ASC, id ASC)
  WHERE status = 'open';

-- migrate:down
-- Guardia anti-destrucción: el down NO borra evidencia de dinero recibido.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM payment_late_confirmations)
     OR EXISTS (SELECT 1 FROM payments WHERE status = 'late_confirmed')
     OR EXISTS (SELECT 1 FROM audit_log WHERE correlation_id IS NOT NULL) THEN
    RAISE EXCEPTION 'down 0042_pagos_pago_tardio abortado: existen pagos tardíos o auditoría correlacionada; preservar la evidencia';
  END IF;
END $$;

DROP INDEX IF EXISTS ix_payment_late_open;
DROP TABLE IF EXISTS payment_late_confirmations;
ALTER TABLE audit_log DROP COLUMN IF EXISTS correlation_id;
ALTER TABLE payments DROP CONSTRAINT IF EXISTS ck_payment_late_confirmed;
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_status_check;
ALTER TABLE payments
  ADD CONSTRAINT payments_status_check
  CHECK (status IN ('created','pending','confirmed','failed','expired','mismatch'));
