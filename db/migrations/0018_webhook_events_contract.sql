-- 0018_webhook_events_contract.sql — secretos en reposo, paso *contract*: el
-- webhook definitivamente deja de tener dónde guardar su cuerpo.
--
-- PRECONDICIÓN DURA (design §8, paso 4): esta migración NO se aplica hasta
-- confirmar que el deploy del código nuevo (Vemper U4 / Binance U6) está
-- corriendo en producción. El código viejo inserta `raw_body`/`payload`; con
-- esas columnas dropeadas el INSERT falla con 42703 ⇒ webhook 500 + reintento
-- del proveedor. Es recuperable pero evitable: primero el deploy, después 0018.
--
-- BORRA DATOS DE FORMA IRREVERSIBLE: el scrub de la ventana y el DROP de
-- raw_body/payload eliminan el cuerpo para siempre. El `down` restaura la
-- FORMA vacía, no los datos: la restauración real es el dump tomado antes del
-- scrub (constitución → Datos destructivos). Sin dump, no se corre.

-- migrate:up

-- 1) Las columnas de 0017 son la base del contrato. IF NOT EXISTS para que la
--    migración sea re-aplicable tras un `down`/`up` de sí misma.
ALTER TABLE webhook_events
  ADD COLUMN IF NOT EXISTS body_sha256   bytea,
  ADD COLUMN IF NOT EXISTS body_bytes    integer,
  ADD COLUMN IF NOT EXISTS body_redacted jsonb;

-- 2) Red de seguridad: entre 0017 y el deploy el código viejo pudo escribir
--    cuerpo (raw_body/payload con hash NULL). Se re-scrubbea antes de dropear.
--    La función es de 0017; si ya no existe (ciclo down/up de esta migración),
--    no hay cuerpos que hashear porque el `down` recrea las columnas VACÍAS. Si
--    esa suposición se rompiera, la guarda del paso 3 aborta: nunca se dropea
--    un cuerpo que quedó sin hash.
DO $$
DECLARE
  n integer;
BEGIN
  IF to_regprocedure('redact_webhook_events(integer)') IS NULL THEN
    RETURN;
  END IF;
  LOOP
    n := redact_webhook_events(5000);
    EXIT WHEN n = 0;
  END LOOP;
END $$;

-- 3) `body_sha256` pasa a NOT NULL, pero solo si toda fila tiene hash. Una fila
--    con `payload` y sin `raw_body` no tiene bytes originales que hashear
--    (sha256(NULL) es NULL); inventarle el hash de '' rompería AC-HASH-1 (hash
--    de los bytes exactos) y borrar la fila destruiría un dato que quizá se
--    recupera del dump. Se elige la opción MENOS destructiva: abortar ruidoso
--    con conteo y dejar la decisión al operador (mismo patrón que la guarda de
--    messages en 0017: no se borra ni se cifra a ciegas). En la BD de test la
--    cuenta es 0 (verificado en el apply de la unidad).
DO $$
DECLARE
  sin_hash integer;
BEGIN
  SELECT count(*) INTO sin_hash FROM webhook_events WHERE body_sha256 IS NULL;
  IF sin_hash > 0 THEN
    RAISE EXCEPTION 'webhook_events con body_sha256 NULL (% filas): sin raw_body no hay bytes que hashear. Recuperá el cuerpo del dump antes de aplicar 0018; no se inventa el hash ni se borran filas', sin_hash;
  END IF;
END $$;

ALTER TABLE webhook_events ALTER COLUMN body_sha256 SET NOT NULL;
ALTER TABLE webhook_events DROP COLUMN IF EXISTS raw_body;
ALTER TABLE webhook_events DROP COLUMN IF EXISTS payload;

-- 4) La función de scrub se queda sin usuarios: el código nuevo ya no escribe
--    cuerpo, así que no hay ventana que volver a hashear.
DROP FUNCTION IF EXISTS redact_webhook_events(integer);

-- migrate:down

-- Restaura solo la FORMA: recrea raw_body/payload nullable y VACÍAS (no revive
-- datos, es imposible: los cuerpos se destruyeron en 0017/0018). body_* se
-- dejan intactas para no perder los hashes; el esquema exacto previo se
-- recupera con el dump, no con un ALTER sobre un cuerpo borrado.
ALTER TABLE webhook_events ADD COLUMN IF NOT EXISTS raw_body text;
ALTER TABLE webhook_events ADD COLUMN IF NOT EXISTS payload jsonb;
ALTER TABLE webhook_events ALTER COLUMN body_sha256 DROP NOT NULL;
