-- migrate:up
-- Origen del pedido y admin creador para alta manual desde el panel.
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS origin text NOT NULL DEFAULT 'storefront';

ALTER TABLE orders
  DROP CONSTRAINT IF EXISTS orders_origin_check;

ALTER TABLE orders
  ADD CONSTRAINT orders_origin_check CHECK (origin IN ('storefront', 'admin'));

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS created_by_admin_id uuid NULL REFERENCES users(id);

CREATE INDEX IF NOT EXISTS ix_orders_origin ON orders (origin);

CREATE INDEX IF NOT EXISTS ix_orders_created_by_admin ON orders (created_by_admin_id)
  WHERE created_by_admin_id IS NOT NULL;

-- migrate:down
-- Reversible si no hay pedidos creados manualmente; si los hay, aborta para no perder trazabilidad.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM orders WHERE origin = 'admin' OR created_by_admin_id IS NOT NULL) THEN
    RAISE EXCEPTION
      'down 0038_pedidos_origen_alta_manual abortado: hay pedidos con origen admin';
  END IF;
  DROP INDEX IF EXISTS ix_orders_created_by_admin;
  DROP INDEX IF EXISTS ix_orders_origin;
  ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_origin_check;
  ALTER TABLE orders DROP COLUMN IF EXISTS created_by_admin_id;
  ALTER TABLE orders DROP COLUMN IF EXISTS origin;
END $$;
