-- migrate:up

-- Producto en varias categorías (orden estable por position) + categoría de portada
-- + campos del comprador a nivel producto (fuente única; las variantes los heredan).
CREATE TABLE IF NOT EXISTS product_categories (
  product_id uuid NOT NULL REFERENCES products(id),
  category_id uuid NOT NULL REFERENCES categories(id),
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (product_id, category_id)
);

CREATE INDEX IF NOT EXISTS ix_product_categories_category
  ON product_categories (category_id);

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS cover_category_id uuid REFERENCES categories(id);

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS input_schema jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE products
  DROP CONSTRAINT IF EXISTS ck_products_input_schema_array;

ALTER TABLE products
  ADD CONSTRAINT ck_products_input_schema_array
  CHECK (jsonb_typeof(input_schema) = 'array');

-- Backfill: la categoría legada pasa a ser el primer vínculo y la portada.
INSERT INTO product_categories (product_id, category_id, position)
SELECT p.id, p.category_id, 0
FROM products p
WHERE p.category_id IS NOT NULL
ON CONFLICT (product_id, category_id) DO NOTHING;

UPDATE products
SET cover_category_id = category_id
WHERE cover_category_id IS NULL
  AND category_id IS NOT NULL;

-- Backfill: los campos del comprador existentes de la primera variante pasan al
-- producto (solo recargas manuales o productos de proveedor/legado; cuentas y
-- códigos manuales nunca piden campos).
UPDATE products p
SET input_schema = v.input_schema
FROM (
  SELECT DISTINCT ON (product_id) product_id, input_schema
  FROM product_variants
  WHERE deleted_at IS NULL
    AND jsonb_typeof(input_schema) = 'array'
    AND input_schema <> '[]'::jsonb
  ORDER BY product_id, position, created_at, id
) v
WHERE p.id = v.product_id
  AND p.input_schema = '[]'::jsonb
  AND (p.manual_fulfillment_type IS NULL OR p.manual_fulfillment_type = 'manual_topup');

-- El editor reemplaza los vínculos del producto (DELETE + INSERT): el rol de
-- app necesita DELETE explícito en la tabla puente (el ACL por defecto de 0033
-- solo otorga SELECT, INSERT y UPDATE).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE product_categories TO playnex_app_prod;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE product_categories TO playnex_app_qa;
  END IF;
END $$;

-- migrate:down

-- Destructivo: hacer dump previo de product_categories y products.input_schema /
-- cover_category_id antes de bajar. No hay borrado automático de datos de negocio.
DROP TABLE IF EXISTS product_categories;
ALTER TABLE products DROP CONSTRAINT IF EXISTS ck_products_input_schema_array;
ALTER TABLE products DROP COLUMN IF EXISTS input_schema;
ALTER TABLE products DROP COLUMN IF EXISTS cover_category_id;
