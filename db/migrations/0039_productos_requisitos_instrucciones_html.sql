-- migrate:up
-- Requisitos e instrucciones del producto con HTML sanitizado y título editable
-- (specs/admin-producto-editor). Aditivo e idempotente: conserva requirements/instructions
-- en texto plano como fallback.
ALTER TABLE products
  ADD COLUMN IF NOT EXISTS requirements_html text NULL;

ALTER TABLE products
  DROP CONSTRAINT IF EXISTS products_requirements_html_check;

ALTER TABLE products
  ADD CONSTRAINT products_requirements_html_check
  CHECK (requirements_html IS NULL OR octet_length(requirements_html) <= 20480);

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS requirements_title text NULL;

ALTER TABLE products
  DROP CONSTRAINT IF EXISTS products_requirements_title_check;

ALTER TABLE products
  ADD CONSTRAINT products_requirements_title_check
  CHECK (
    requirements_title IS NULL
    OR char_length(btrim(requirements_title)) BETWEEN 1 AND 120
  );

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS instructions_html text NULL;

ALTER TABLE products
  DROP CONSTRAINT IF EXISTS products_instructions_html_check;

ALTER TABLE products
  ADD CONSTRAINT products_instructions_html_check
  CHECK (instructions_html IS NULL OR octet_length(instructions_html) <= 20480);

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS instructions_title text NULL;

ALTER TABLE products
  DROP CONSTRAINT IF EXISTS products_instructions_title_check;

ALTER TABLE products
  ADD CONSTRAINT products_instructions_title_check
  CHECK (
    instructions_title IS NULL
    OR char_length(btrim(instructions_title)) BETWEEN 1 AND 120
  );

-- migrate:down
-- DESTRUCTIVO: dump previo de products y OK explícito del dev antes de correr `down`.
ALTER TABLE products DROP COLUMN IF EXISTS instructions_title;
ALTER TABLE products DROP COLUMN IF EXISTS instructions_html;
ALTER TABLE products DROP COLUMN IF EXISTS requirements_title;
ALTER TABLE products DROP COLUMN IF EXISTS requirements_html;
