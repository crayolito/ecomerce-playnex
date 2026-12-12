-- 0017_webhook_events_redaccion.sql — secretos en reposo: el webhook deja de
-- guardar su cuerpo, se scrubbean las filas existentes y se prohíbe
-- messages.kind='credential'.
--
-- BORRA DATOS Y ES IRREVERSIBLE EN CONTENIDO: el scrub pone raw_body/payload en
-- NULL para siempre. Antes de aplicar en cualquier entorno con datos va el dump
-- `pg_dump -t webhook_events` con timestamp (constitución → Datos destructivos);
-- sin dump, no se corre. El `down` restaura la FORMA, no los cuerpos.
--
-- Orden de deploy obligatorio: esta migración ANTES del código que deja de
-- escribir raw_body/payload. El `SET NOT NULL` de body_sha256 NO va acá: entre
-- esta migración y el deploy el código viejo sigue insertando sin esa columna y
-- el NOT NULL rompería el webhook con un 500 reintentable (va en 0018).

-- migrate:up

-- 1) Expand: hash y resumen del cuerpo junto a las columnas que 0018 retira.
--    raw_body pasa a NULLable porque el código nuevo no escribe cuerpo; el
--    CHECK/NOT NULL del contrato final se endurece en 0018, después del deploy.
ALTER TABLE webhook_events
  ADD COLUMN IF NOT EXISTS body_sha256   bytea,
  ADD COLUMN IF NOT EXISTS body_bytes    integer,
  ADD COLUMN IF NOT EXISTS body_redacted jsonb;
ALTER TABLE webhook_events ALTER COLUMN raw_body DROP NOT NULL;

-- 2) Scrub por lotes del cuerpo histórico. SECURITY DEFINER porque el UPDATE
--    toca filas de todas las fuentes y el rol app no recibe DELETE/UPDATE
--    indiscriminado; search_path fijo (y REVOKE a PUBLIC) para que nadie pueda
--    resolver `sha256`/`convert_to` desde un schema ajeno.
--    sha256/convert_to son built-in de PG ≥ 11 (el repo corre PG 18): se hashean
--    los bytes UTF-8 exactos, la misma semántica que `digestWebhookBody`.
CREATE OR REPLACE FUNCTION redact_webhook_events(max_rows integer DEFAULT 5000)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  n integer;
BEGIN
  WITH victims AS (
    SELECT id FROM webhook_events
    WHERE raw_body IS NOT NULL OR payload IS NOT NULL
    ORDER BY id
    LIMIT max_rows
  )
  UPDATE webhook_events w
     -- COALESCE: la función es idempotente; un body_sha256 ya calculado no se
     -- re-hashea sobre una fila que ya no tiene cuerpo.
     SET body_sha256 = COALESCE(w.body_sha256, sha256(convert_to(w.raw_body, 'UTF8'))),
         body_bytes  = COALESCE(w.body_bytes,  octet_length(convert_to(w.raw_body, 'UTF8'))),
         raw_body    = NULL,
         payload     = NULL
    FROM victims v
   WHERE w.id = v.id;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION redact_webhook_events(integer) FROM PUBLIC;

-- 3) Scrub del backlog existente, por lotes hasta vaciar. No se hace en una
--    sola sentencia para no bloquear la tabla con un volumen desconocido.
--    OJO: una fila con `payload` pero sin `raw_body` queda sin hash
--    (sha256(NULL) es NULL, no un error): su cuerpo no es reconstruible. 0018
--    no puede asumir que toda fila tendrá body_sha256.
DO $$
DECLARE
  n integer;
BEGIN
  LOOP
    n := redact_webhook_events(5000);
    EXIT WHEN n = 0;
  END LOOP;
END $$;

-- 4) Retención de 90 días, misma forma que `purge_provider_requests` (0008).
--    Solo filas ya resueltas (procesadas o con error): una fila con
--    processed_at IS NULL AND processing_error IS NULL es una ventana de
--    reintento viva y NUNCA se borra. Sin SKIP LOCKED porque la corrida ya
--    tiene el advisory lock del tick (una a la vez).
CREATE OR REPLACE FUNCTION purge_webhook_events(max_rows integer DEFAULT 5000)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  n integer;
BEGIN
  WITH victims AS (
    SELECT id FROM webhook_events
    WHERE (processed_at IS NOT NULL OR processing_error IS NOT NULL)
      AND received_at < now() - interval '90 days'
    ORDER BY received_at
    LIMIT max_rows
  )
  DELETE FROM webhook_events w
    USING victims v
  WHERE w.id = v.id;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION purge_webhook_events(integer) FROM PUBLIC;

-- 5) messages.kind='credential' queda prohibido: ningún flujo lo emite (el chat
--    es solo texto y las credenciales viajan cifradas en deliveries). La guarda
--    ABORTA si hay filas: no se borran ni se cifran a ciegas, decide el DEV.
DO $$
DECLARE
  credential_rows integer;
BEGIN
  SELECT count(*) INTO credential_rows FROM messages WHERE kind = 'credential';
  IF credential_rows > 0 THEN
    RAISE EXCEPTION 'messages.kind=credential con % filas: cifrar/purgar antes de prohibir',
      credential_rows;
  END IF;
END $$;

-- Idempotente: DROP IF EXISTS + ADD con el nombre real del baseline (0001:549).
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_kind_check;
ALTER TABLE messages ADD CONSTRAINT messages_kind_check CHECK (kind = 'text');

-- 6) Grants al rol app (patrón 0008: idempotente, solo si el rol existe).
--    EXECUTE en ambas funciones y SIN DELETE de tabla: el borrado ocurre dentro
--    de la función SECURITY DEFINER, nunca con un DELETE del rol app.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT EXECUTE ON FUNCTION redact_webhook_events(integer) TO playnex_app_prod;
    GRANT EXECUTE ON FUNCTION purge_webhook_events(integer)  TO playnex_app_prod;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT EXECUTE ON FUNCTION redact_webhook_events(integer) TO playnex_app_qa;
    GRANT EXECUTE ON FUNCTION purge_webhook_events(integer)  TO playnex_app_qa;
  END IF;
END $$;

-- migrate:down

-- Restaura la FORMA previa, no los datos: los cuerpos ya no existen y no hay
-- nada que revivir. La restauración real es el dump tomado antes del scrub.
DROP FUNCTION IF EXISTS purge_webhook_events(integer);
DROP FUNCTION IF EXISTS redact_webhook_events(integer);

ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_kind_check;
ALTER TABLE messages ADD CONSTRAINT messages_kind_check CHECK (kind IN ('text', 'credential'));

-- raw_body vuelve a NOT NULL solo si no quedaron filas sin cuerpo. Tras el
-- scrub toda fila histórica lo tiene NULL y rellenarlas con '' sería inventar
-- datos: en ese caso la columna queda nullable y se avisa (el esquema previo
-- exacto se recupera con el dump, no con un ALTER sobre un cuerpo borrado).
DO $$
DECLARE
  null_rows integer;
BEGIN
  SELECT count(*) INTO null_rows FROM webhook_events WHERE raw_body IS NULL;
  IF null_rows > 0 THEN
    RAISE NOTICE 'webhook_events.raw_body queda nullable: % filas sin cuerpo (scrub de 0017)', null_rows;
  ELSE
    ALTER TABLE webhook_events ALTER COLUMN raw_body SET NOT NULL;
  END IF;
END $$;

ALTER TABLE webhook_events
  DROP COLUMN IF EXISTS body_redacted,
  DROP COLUMN IF EXISTS body_bytes,
  DROP COLUMN IF EXISTS body_sha256;
