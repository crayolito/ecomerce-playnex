-- migrate:up
-- Categorías: destacada en el home (sin tope, la elige el admin) y origen
-- (admin | proveedor | desconocido para filas previas a esta migración).
ALTER TABLE categories
  ADD COLUMN IF NOT EXISTS is_home_featured boolean NOT NULL DEFAULT false;
ALTER TABLE categories
  ADD COLUMN IF NOT EXISTS origin_source text NOT NULL DEFAULT 'unknown';
ALTER TABLE categories
  ADD COLUMN IF NOT EXISTS origin_provider text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'categories'::regclass
      AND conname = 'categories_origin_source_check'
  ) THEN
    ALTER TABLE categories
      ADD CONSTRAINT categories_origin_source_check
      CHECK (origin_source IN ('admin', 'provider', 'unknown'));
  END IF;
END $$;

-- Backfill: conservar el home actual marcando las categorías activas con productos
-- que ocupaban los primeros 6 lugares por position (selección previa al flag).
UPDATE categories c
SET is_home_featured = true
WHERE c.id IN (
  SELECT c2.id
  FROM categories c2
  WHERE c2.deleted_at IS NULL
    AND c2.status = 'active'
    AND EXISTS (
      SELECT 1
      FROM products p
      WHERE p.deleted_at IS NULL
        AND p.status = 'active'
        AND (
          EXISTS (
            SELECT 1 FROM product_categories pc
            WHERE pc.product_id = p.id AND pc.category_id = c2.id
          )
          OR (
            NOT EXISTS (
              SELECT 1 FROM product_categories pc_any
              WHERE pc_any.product_id = p.id
            )
            AND p.category_id = c2.id
          )
        )
    )
  ORDER BY c2.position, lower(c2.name), c2.id
  LIMIT 6
);

-- migrate:down
ALTER TABLE categories DROP CONSTRAINT IF EXISTS categories_origin_source_check;
ALTER TABLE categories DROP COLUMN IF EXISTS origin_provider;
ALTER TABLE categories DROP COLUMN IF EXISTS origin_source;
ALTER TABLE categories DROP COLUMN IF EXISTS is_home_featured;
