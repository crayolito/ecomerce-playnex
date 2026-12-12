-- 0016_entrega_chat_cierre_trazado.sql — Cierre trazado de solicitudes de soporte.
--
-- Corrige la enmienda 6 de specs/entrega-chat: `closed_by` NO pasa a texto. La
-- columna ya existe desde 0001 como `uuid REFERENCES users(id)` y conserva la FK;
-- un CHECK con 'guest'/'system' dentro de la misma columna habría perdido el
-- vínculo referencial con users (y el actor "sistema" no es un usuario).
--
-- Modelo final:
--   closed_by      uuid NULL → users(id)   (0001; no se toca)
--   closed_by_type text NULL IN ('customer','admin','system')
--   'customer' = cliente (comprador registrado o revendedor) o invitado por token
--                (en ese caso closed_by queda NULL: no hay user_id)
--   'admin'    = admin que cierra: closed_by OBLIGATORIO (regla del CHECK)
--   'system'   = cierre por resolución (entrega manual o refund done/rejected)
--
-- Aditiva y reversible: las filas históricas quedan con closed_by_type NULL; no
-- se reescribe ni se borra ningún dato.

-- migrate:up

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS closed_by_type text;

ALTER TABLE conversations
  DROP CONSTRAINT IF EXISTS ck_conv_closed_by_type;
ALTER TABLE conversations
  ADD CONSTRAINT ck_conv_closed_by_type
  CHECK (closed_by_type IS NULL OR closed_by_type IN ('customer', 'admin', 'system'));

ALTER TABLE conversations
  DROP CONSTRAINT IF EXISTS ck_conv_closed_by_admin;
ALTER TABLE conversations
  ADD CONSTRAINT ck_conv_closed_by_admin
  CHECK (closed_by_type IS DISTINCT FROM 'admin' OR closed_by IS NOT NULL);

-- migrate:down

ALTER TABLE conversations DROP CONSTRAINT IF EXISTS ck_conv_closed_by_admin;
ALTER TABLE conversations DROP CONSTRAINT IF EXISTS ck_conv_closed_by_type;
ALTER TABLE conversations DROP COLUMN IF EXISTS closed_by_type;
