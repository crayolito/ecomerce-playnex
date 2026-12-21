-- migrate:up

-- 0048 — Chat: hilo manual_request por pedido, imágenes adjuntas y mensaje de
-- entrega editable (S5/S6/S7).
--
-- Aditiva salvo los CHECK viejos de messages (kind/body), que se reemplazan
-- por la forma nueva. Los datos históricos se conservan: `order_item_id` en
-- conversations queda como referencia de historial. Idempotente.

-- 1) conversations: manual_request pasa a ser un hilo por pedido.
UPDATE conversations c
SET order_id = oi.order_id
FROM order_items oi
WHERE c.order_id IS NULL
  AND c.order_item_id = oi.id;

-- Si había más de un manual_request abierto para el mismo pedido, se conserva
-- el más antiguo abierto y el resto se cierra como cierre de sistema.
WITH ranked AS (
  SELECT id,
         row_number() OVER (PARTITION BY order_id ORDER BY created_at ASC, id ASC) AS rn
  FROM conversations
  WHERE topic = 'manual_request'
    AND status = 'open'
    AND order_id IS NOT NULL
)
UPDATE conversations c
SET status = 'closed',
    closed_at = COALESCE(c.closed_at, now()),
    closed_by = NULL,
    closed_by_type = 'system',
    updated_at = now()
FROM ranked r
WHERE c.id = r.id
  AND r.rn > 1;

DROP INDEX IF EXISTS uq_conversations_one_open_manual_request;
ALTER TABLE conversations
  DROP CONSTRAINT IF EXISTS uq_conversations_one_open_manual_request;

CREATE UNIQUE INDEX IF NOT EXISTS uq_conversations_one_open_manual_order
  ON conversations (order_id)
  WHERE status = 'open' AND topic = 'manual_request' AND order_id IS NOT NULL;

ALTER TABLE conversations
  DROP CONSTRAINT IF EXISTS ck_conv_manual_request_order;
ALTER TABLE conversations
  ADD CONSTRAINT ck_conv_manual_request_order
  CHECK (topic <> 'manual_request' OR order_id IS NOT NULL);

-- Cola acotada del auto-cierre 24 h de consultas generales (tick registrado).
CREATE INDEX IF NOT EXISTS ix_conversations_general_open_activity
  ON conversations (COALESCE(last_message_at, created_at))
  WHERE status = 'open' AND topic = 'general';

-- 2) messages: kinds text/image/delivery + columnas de adjunto y entrega.
ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS image_public_id text,
  ADD COLUMN IF NOT EXISTS image_version integer,
  ADD COLUMN IF NOT EXISTS image_width integer,
  ADD COLUMN IF NOT EXISTS image_height integer,
  ADD COLUMN IF NOT EXISTS image_format text,
  ADD COLUMN IF NOT EXISTS image_bytes integer,
  ADD COLUMN IF NOT EXISTS order_item_id uuid REFERENCES order_items(id),
  ADD COLUMN IF NOT EXISTS delivery_fields jsonb,
  ADD COLUMN IF NOT EXISTS edited_at timestamptz;

ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_kind_check;
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_body_check;
ALTER TABLE messages DROP CONSTRAINT IF EXISTS ck_messages_shape;

-- El kind legado `credential` (hoy plano) se conserva como `text` antes de
-- aplicar el CHECK nuevo; ningún body se modifica.
UPDATE messages SET kind = 'text' WHERE kind = 'credential';

ALTER TABLE messages
  ADD CONSTRAINT messages_kind_check CHECK (kind IN ('text', 'image', 'delivery'));

ALTER TABLE messages
  ADD CONSTRAINT ck_messages_shape CHECK (
    (
      kind = 'text'
      AND length(body) BETWEEN 1 AND 4000
      AND image_public_id IS NULL
      AND image_version IS NULL
      AND image_width IS NULL
      AND image_height IS NULL
      AND image_format IS NULL
      AND image_bytes IS NULL
      AND order_item_id IS NULL
      AND delivery_fields IS NULL
    )
    OR (
      kind = 'image'
      AND length(body) BETWEEN 0 AND 4000
      AND image_public_id IS NOT NULL
      AND length(image_public_id) BETWEEN 1 AND 200
      AND image_version IS NOT NULL
      AND image_version > 0
      AND image_width IS NOT NULL
      AND image_width > 0
      AND image_height IS NOT NULL
      AND image_height > 0
      AND image_format IS NOT NULL
      AND image_format IN ('jpg', 'jpeg', 'png', 'webp')
      AND image_bytes IS NOT NULL
      AND image_bytes BETWEEN 1 AND 5242880
      AND order_item_id IS NULL
      AND delivery_fields IS NULL
    )
    OR (
      kind = 'delivery'
      AND length(body) BETWEEN 1 AND 4000
      AND order_item_id IS NOT NULL
      AND delivery_fields IS NOT NULL
      AND jsonb_typeof(delivery_fields) = 'object'
      AND image_public_id IS NULL
      AND image_version IS NULL
      AND image_width IS NULL
      AND image_height IS NULL
      AND image_format IS NULL
      AND image_bytes IS NULL
    )
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_messages_delivery_item
  ON messages (order_item_id)
  WHERE kind = 'delivery';

-- 3) ACL idempotente para los roles de app (sin DELETE, como 0033).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE conversations TO playnex_app_prod;
    GRANT SELECT, INSERT, UPDATE ON TABLE messages TO playnex_app_prod;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE conversations TO playnex_app_qa;
    GRANT SELECT, INSERT, UPDATE ON TABLE messages TO playnex_app_qa;
  END IF;
END $$;

-- migrate:down

-- Reversa segura: no borra mensajes image/delivery ni reabre conversaciones
-- cerradas por deduplicación. Si hay filas nuevas, se aborta para no perder
-- datos (exportar/limpiar y reintentar). El backfill de `order_id` queda.

DO $$
DECLARE
  incompatible integer;
BEGIN
  SELECT count(*) INTO incompatible
  FROM messages
  WHERE kind IN ('image', 'delivery');
  IF incompatible > 0 THEN
    RAISE EXCEPTION
      '0048 down bloqueado: existen % mensajes image/delivery; exportar/limpiar antes de revertir',
      incompatible;
  END IF;
END $$;

DROP INDEX IF EXISTS uq_messages_delivery_item;
ALTER TABLE messages DROP CONSTRAINT IF EXISTS ck_messages_shape;
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_body_check;
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_kind_check;

ALTER TABLE messages
  DROP COLUMN IF EXISTS edited_at,
  DROP COLUMN IF EXISTS delivery_fields,
  DROP COLUMN IF EXISTS order_item_id,
  DROP COLUMN IF EXISTS image_bytes,
  DROP COLUMN IF EXISTS image_format,
  DROP COLUMN IF EXISTS image_height,
  DROP COLUMN IF EXISTS image_width,
  DROP COLUMN IF EXISTS image_version,
  DROP COLUMN IF EXISTS image_public_id;

ALTER TABLE messages
  ADD CONSTRAINT messages_body_check CHECK (length(body) BETWEEN 1 AND 4000);
ALTER TABLE messages
  ADD CONSTRAINT messages_kind_check CHECK (kind = 'text');

DROP INDEX IF EXISTS ix_conversations_general_open_activity;
DROP INDEX IF EXISTS uq_conversations_one_open_manual_order;
ALTER TABLE conversations DROP CONSTRAINT IF EXISTS ck_conv_manual_request_order;
CREATE UNIQUE INDEX IF NOT EXISTS uq_conversations_one_open_manual_request
  ON conversations (order_item_id)
  WHERE status = 'open' AND topic = 'manual_request' AND order_item_id IS NOT NULL;
