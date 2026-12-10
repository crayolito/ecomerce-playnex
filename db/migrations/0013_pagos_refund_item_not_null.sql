-- migrate:up
-- DP-2 cerrada: el reembolso es SIEMPRE por ítem (AC-R-22 aplicado).
-- NOT VALID: aplica a filas nuevas sin backfill ni VALIDATE; las filas
-- históricas con order_item_id NULL siguen legibles.
ALTER TABLE refunds
  ADD CONSTRAINT ck_refund_item_not_null
  CHECK (order_item_id IS NOT NULL) NOT VALID;

-- migrate:down
ALTER TABLE refunds DROP CONSTRAINT IF EXISTS ck_refund_item_not_null;
