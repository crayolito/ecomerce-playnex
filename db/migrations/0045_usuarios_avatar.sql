-- migrate:up
-- Avatar Michi del usuario (S15): ruta del preset elegido (`/michis/michiN.jpg`) o NULL
-- para usar el Michi por defecto derivado del usuario. Aditivo e idempotente.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS avatar text NULL;

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS users_avatar_check;

ALTER TABLE users
  ADD CONSTRAINT users_avatar_check
  CHECK (avatar IS NULL OR (char_length(avatar) BETWEEN 1 AND 500 AND avatar LIKE '/michis/michi%'));

-- migrate:down
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM users WHERE avatar IS NOT NULL) THEN
    RAISE EXCEPTION
      'down 0045_usuarios_avatar abortado: hay usuarios con avatar; preservar la elección';
  END IF;
  ALTER TABLE users DROP CONSTRAINT IF EXISTS users_avatar_check;
  ALTER TABLE users DROP COLUMN IF EXISTS avatar;
END $$;
