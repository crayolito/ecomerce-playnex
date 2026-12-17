-- migrate:up
-- Categorías admin: descripción e imagen por URL (Cloudinary o externa).
-- Idempotente: ADD COLUMN IF NOT EXISTS. No toca image_public_id.
ALTER TABLE categories ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS image_url text;

-- migrate:down
-- Reversible si no hay datos en las columnas nuevas.
-- Si hay filas con description o image_url no nulos, aborta para no perder contenido.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM categories
    WHERE description IS NOT NULL OR image_url IS NOT NULL
  ) THEN
    RAISE EXCEPTION
      'down 0036_categorias_descripcion_imagen abortado: hay categorías con description o image_url; preservar el contenido';
  END IF;
  ALTER TABLE categories DROP COLUMN IF EXISTS description;
  ALTER TABLE categories DROP COLUMN IF EXISTS image_url;
END $$;
