-- migrate:up
-- Entrega + solicitudes (aditiva, mínima). No crea tablas: el modelo vive en 0001.
-- Sin DROP de historial, sin tocar messages y sin settings de retención/auto-cierre.
-- dbmate ejecuta esta migración en una transacción: no se agrega BEGIN/COMMIT.

-- Nota corta opcional de la solicitud (única entrada de texto del módulo).
ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE conversations DROP CONSTRAINT IF EXISTS ck_conv_note_length;
ALTER TABLE conversations
  ADD CONSTRAINT ck_conv_note_length
  CHECK (note IS NULL OR length(note) BETWEEN 1 AND 280);

-- Umbral de alerta de entrega manual (15–30 min).
ALTER TABLE store_settings
  ADD COLUMN IF NOT EXISTS manual_fulfillment_alert_minutes integer NOT NULL DEFAULT 20;
ALTER TABLE store_settings DROP CONSTRAINT IF EXISTS ck_settings_manual_alert_minutes;
ALTER TABLE store_settings
  ADD CONSTRAINT ck_settings_manual_alert_minutes
  CHECK (manual_fulfillment_alert_minutes BETWEEN 15 AND 30);

-- Contacto público del admin (solo lectura en /pedido y /soporte).
-- NULL = sin canal configurado: la UI no inventa un dato.
ALTER TABLE store_settings
  ADD COLUMN IF NOT EXISTS support_email citext;
ALTER TABLE store_settings
  ADD COLUMN IF NOT EXISTS support_whatsapp text;
ALTER TABLE store_settings DROP CONSTRAINT IF EXISTS ck_settings_support_whatsapp_e164;
ALTER TABLE store_settings
  ADD CONSTRAINT ck_settings_support_whatsapp_e164
  CHECK (support_whatsapp IS NULL OR support_whatsapp ~ '^\+[1-9][0-9]{7,14}$');

-- Contacto OPCIONAL del invitado para coordinar el reembolso manual.
-- E.164; nunca se loguea; visible solo en Admin ORD; se purga a los 30 días.
ALTER TABLE refunds
  ADD COLUMN IF NOT EXISTS guest_whatsapp text;
ALTER TABLE refunds DROP CONSTRAINT IF EXISTS ck_refund_guest_whatsapp_e164;
ALTER TABLE refunds
  ADD CONSTRAINT ck_refund_guest_whatsapp_e164
  CHECK (guest_whatsapp IS NULL OR guest_whatsapp ~ '^\+[1-9][0-9]{7,14}$');

-- Una sola solicitud general abierta por usuario.
CREATE UNIQUE INDEX IF NOT EXISTS uq_conversations_one_open_general_user
  ON conversations (user_id)
  WHERE status = 'open' AND topic = 'general' AND user_id IS NOT NULL;

-- Una sola solicitud abierta por pedido (0004 ya la crea; IF NOT EXISTS evita colisión).
CREATE UNIQUE INDEX IF NOT EXISTS uq_conversations_one_open_order_issue
  ON conversations (order_id)
  WHERE status = 'open' AND topic = 'order_issue' AND order_id IS NOT NULL;

-- Una sola solicitud abierta por ítem manual.
CREATE UNIQUE INDEX IF NOT EXISTS uq_conversations_one_open_manual_request
  ON conversations (order_item_id)
  WHERE status = 'open' AND topic = 'manual_request' AND order_item_id IS NOT NULL;

-- Un reembolso activo por conversación (un 'rejected' previo permite reintentar).
CREATE UNIQUE INDEX IF NOT EXISTS uq_refunds_one_active_per_conversation
  ON refunds (conversation_id)
  WHERE conversation_id IS NOT NULL AND status IN ('requested', 'done');

-- Soporte de consultas de la cola de atención.
CREATE INDEX IF NOT EXISTS ix_conversations_order_item
  ON conversations (order_item_id) WHERE order_item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_order_items_awaiting_manual
  ON order_items (updated_at) WHERE fulfillment_status = 'awaiting_manual';
CREATE INDEX IF NOT EXISTS ix_order_items_failed
  ON order_items (updated_at) WHERE fulfillment_status = 'failed';

-- Única purga de la fase (enmienda 2): el WhatsApp del invitado.
-- No borra la fila ni toca reason/guest_email/notas.
CREATE OR REPLACE FUNCTION purge_refund_guest_contact()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  purged integer;
BEGIN
  UPDATE refunds
     SET guest_whatsapp = NULL, updated_at = now()
   WHERE guest_whatsapp IS NOT NULL
     AND status IN ('done', 'rejected')
     AND COALESCE(processed_at, updated_at) <= now() - interval '30 days';
  GET DIAGNOSTICS purged = ROW_COUNT;
  RETURN purged;
END;
$$;

REVOKE ALL ON FUNCTION purge_refund_guest_contact() FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT EXECUTE ON FUNCTION purge_refund_guest_contact() TO playnex_app_prod;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT EXECUTE ON FUNCTION purge_refund_guest_contact() TO playnex_app_qa;
  END IF;
END $$;

-- migrate:down
-- DESTRUCTIVO parcial: pierde el umbral configurado, los contactos de soporte y
-- el WhatsApp del invitado. No hay pérdida de historial financiero. Dump previo
-- obligatorio si hay datos reales (constitución → datos destructivos).

DROP FUNCTION IF EXISTS purge_refund_guest_contact();
DROP INDEX IF EXISTS ix_order_items_failed;
DROP INDEX IF EXISTS ix_order_items_awaiting_manual;
DROP INDEX IF EXISTS ix_conversations_order_item;
DROP INDEX IF EXISTS uq_refunds_one_active_per_conversation;
DROP INDEX IF EXISTS uq_conversations_one_open_manual_request;
DROP INDEX IF EXISTS uq_conversations_one_open_order_issue;
DROP INDEX IF EXISTS uq_conversations_one_open_general_user;

ALTER TABLE refunds
  DROP CONSTRAINT IF EXISTS ck_refund_guest_whatsapp_e164,
  DROP COLUMN IF EXISTS guest_whatsapp;

ALTER TABLE store_settings
  DROP CONSTRAINT IF EXISTS ck_settings_support_whatsapp_e164,
  DROP CONSTRAINT IF EXISTS ck_settings_manual_alert_minutes,
  DROP COLUMN IF EXISTS manual_fulfillment_alert_minutes,
  DROP COLUMN IF EXISTS support_email,
  DROP COLUMN IF EXISTS support_whatsapp;

ALTER TABLE conversations
  DROP CONSTRAINT IF EXISTS ck_conv_note_length,
  DROP COLUMN IF EXISTS note;
