-- migrate:up
-- Reembolsos por ítem (expand puro): habilita el estado 'approved'.
-- No borra filas ni columnas; el único DROP es un índice (no toca datos).
-- dbmate corre esta migración en una transacción: sin BEGIN/COMMIT.

-- `refunds.status` nació inline en 0001 (PG lo nombró refunds_status_check).
-- Se aceptan los dos nombres candidatos: si otra migración lo recreó, igual converge.
ALTER TABLE refunds DROP CONSTRAINT IF EXISTS refunds_status_check;
ALTER TABLE refunds DROP CONSTRAINT IF EXISTS ck_refund_status;
ALTER TABLE refunds
  ADD CONSTRAINT ck_refund_status
  CHECK (status IN ('requested', 'approved', 'done', 'rejected'));

-- Traza de la aprobación del admin (quién y cuándo).
ALTER TABLE refunds ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES users(id);
ALTER TABLE refunds ADD COLUMN IF NOT EXISTS approved_at timestamptz;

-- `approved` exige actor y fecha: el estado nunca queda huérfano.
ALTER TABLE refunds DROP CONSTRAINT IF EXISTS ck_refund_approved;
ALTER TABLE refunds
  ADD CONSTRAINT ck_refund_approved
  CHECK (
    status <> 'approved'
    OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)
  );

-- Una solicitud ACTIVA por ÍTEM (enmienda por ítem): un pedido puede tener varias
-- activas si son de ítems distintos. Es la ÚNICA invariante de unicidad de solicitudes.
CREATE UNIQUE INDEX IF NOT EXISTS uq_refunds_one_active_per_item
  ON refunds (order_item_id)
  WHERE order_item_id IS NOT NULL AND status IN ('requested', 'approved');

-- Enmienda «cierre de huecos»: se retira la unicidad por conversación de 0007
-- (una conversación order_issue por pedido produce varios refunds, uno por ítem).
-- NO se edita 0007; el down de 0011 la recrea.
DROP INDEX IF EXISTS uq_refunds_one_active_per_conversation;

-- Soporte del tope por ítem (AC-R-08): SUM de activos+done por línea.
CREATE INDEX IF NOT EXISTS ix_refunds_item_active
  ON refunds (order_item_id)
  WHERE order_item_id IS NOT NULL AND status IN ('requested', 'approved', 'done');

-- migrate:down
-- Falla cerrado si el rollback perdería información: filas 'approved' quedarían sin
-- estado válido y dos activas de la misma conversación impedirían recrear el índice de 0007.
-- Se resuelve a mano, sin borrar datos.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM refunds WHERE status = 'approved') THEN
    RAISE EXCEPTION
      'down 0011 abortado: existen refunds con status=approved; resolver a mano (no se borran datos)';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM refunds
    WHERE conversation_id IS NOT NULL AND status IN ('requested', 'done')
    GROUP BY conversation_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION
      'down 0011 abortado: hay más de una solicitud activa por conversación; resolver a mano (no se borran datos)';
  END IF;
END $$;

-- Recrea el índice de 0007.
CREATE UNIQUE INDEX IF NOT EXISTS uq_refunds_one_active_per_conversation
  ON refunds (conversation_id)
  WHERE conversation_id IS NOT NULL AND status IN ('requested', 'done');

DROP INDEX IF EXISTS ix_refunds_item_active;
DROP INDEX IF EXISTS uq_refunds_one_active_per_item;

ALTER TABLE refunds DROP CONSTRAINT IF EXISTS ck_refund_approved;
ALTER TABLE refunds DROP COLUMN IF EXISTS approved_at;
ALTER TABLE refunds DROP COLUMN IF EXISTS approved_by;

ALTER TABLE refunds DROP CONSTRAINT IF EXISTS ck_refund_status;
ALTER TABLE refunds ADD CONSTRAINT ck_refund_status
  CHECK (status IN ('requested', 'done', 'rejected'));
