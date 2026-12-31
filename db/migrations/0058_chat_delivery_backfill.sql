-- migrate:up
-- S5: los avisos legacy `system` ("Entrega manual entregada:") pasan a ser
-- mensajes `delivery` admin con `delivery_fields` estructurados (`kind=fields`)
-- y `order_item_id`. Si el ítem ya tiene un mensaje `delivery`, se conserva ese
-- y se elimina el aviso system duplicado. Sin parser legacy en runtime.

DROP TABLE IF EXISTS _legacy_chat_deliveries;

CREATE TEMP TABLE _legacy_chat_deliveries AS
WITH legacy AS (
  SELECT
    m.id AS message_id,
    m.body AS body,
    match.order_item_id,
    match.delivered_by,
    fields.fields_json,
    fields.fields_text,
    row_number() OVER (
      PARTITION BY match.order_item_id
      ORDER BY m.created_at DESC, m.id DESC
    ) AS item_rank
  FROM messages m
  JOIN conversations conv ON conv.id = m.conversation_id
  JOIN LATERAL (
    SELECT oi.id AS order_item_id, d.delivered_by
    FROM order_items oi
    JOIN deliveries d
      ON d.order_item_id = oi.id
     AND d.source = 'admin_manual'
     AND d.status = 'delivered'
     AND d.delivered_by IS NOT NULL
    WHERE oi.order_id = conv.order_id
    ORDER BY
      (oi.id = conv.order_item_id) DESC,
      abs(extract(epoch from (d.delivered_at - m.created_at))) ASC,
      d.delivered_at DESC,
      d.id DESC
    LIMIT 1
  ) match ON true
  LEFT JOIN LATERAL (
    SELECT
      COALESCE(
        jsonb_agg(
          jsonb_build_object('label', p.label, 'value', p.value)
          ORDER BY p.ord
        ),
        '[]'::jsonb
      ) AS fields_json,
      COALESCE(
        string_agg(p.label || ': ' || p.value, E'\n' ORDER BY p.ord),
        ''
      ) AS fields_text
    FROM (
      SELECT
        lines.ord,
        COALESCE(
          NULLIF(
            btrim((regexp_match(lines.token, '^([^:]+):(.*)$'))[1]),
            ''
          ),
          'Detalle'
        ) AS label,
        btrim(
          COALESCE(
            (regexp_match(lines.token, '^([^:]+):(.*)$'))[2],
            lines.token
          )
        ) AS value
      FROM (
        SELECT
          part.ord,
          btrim(part.line) AS token
        FROM regexp_split_to_table(
          replace(m.body, E'\r\n', E'\n'),
          E'\n'
        ) WITH ORDINALITY AS part(line, ord)
        WHERE part.ord > 1
      ) lines
      WHERE lines.token <> ''
    ) p
  ) fields ON true
  WHERE m.sender_type = 'system'
    AND m.kind = 'text'
    AND m.body LIKE 'Entrega manual entregada:%'
    AND conv.order_id IS NOT NULL
)
SELECT
  message_id,
  order_item_id,
  delivered_by,
  fields_json,
  fields_text,
  item_rank
FROM legacy;

-- Duplicados legacy o ítems que ya tienen un mensaje `delivery`: se elimina el aviso.
DELETE FROM messages m
USING _legacy_chat_deliveries l
WHERE m.id = l.message_id
  AND (
    l.item_rank > 1
    OR EXISTS (
      SELECT 1
      FROM messages d
      WHERE d.kind = 'delivery'
        AND d.order_item_id = l.order_item_id
    )
  );

-- Conversión del aviso restante (uno por ítem) a mensaje `delivery` admin.
UPDATE messages m
SET sender_type = 'admin',
    sender_user_id = l.delivered_by,
    kind = 'delivery',
    order_item_id = l.order_item_id,
    delivery_fields = jsonb_build_object('kind', 'fields', 'fields', l.fields_json),
    body = CASE
      WHEN btrim(l.fields_text) <> '' THEN left(l.fields_text, 4000)
      ELSE left(
        COALESCE(
          NULLIF(
            regexp_replace(m.body, '^Entrega manual entregada:[[:space:]]*', ''),
            ''
          ),
          m.body
        ),
        4000
      )
    END
FROM _legacy_chat_deliveries l
WHERE m.id = l.message_id
  AND l.item_rank = 1
  AND NOT EXISTS (
    SELECT 1
    FROM messages d
    WHERE d.kind = 'delivery'
      AND d.order_item_id = l.order_item_id
  )
  AND length(
    CASE
      WHEN btrim(l.fields_text) <> '' THEN left(l.fields_text, 4000)
      ELSE left(
        COALESCE(
          NULLIF(
            regexp_replace(m.body, '^Entrega manual entregada:[[:space:]]*', ''),
            ''
          ),
          m.body
        ),
        4000
      )
    END
  ) >= 1;

DROP TABLE IF EXISTS _legacy_chat_deliveries;

-- migrate:down
-- Backfill de datos irreversible sin backup: reconstruir el aviso `system`
-- original exigiría el texto exacto previo; no se ejecuta en down. El esquema
-- de `messages` queda intacto (0058 no altera columnas ni constraints).
