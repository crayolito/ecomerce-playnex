-- migrate:up

-- Limpieza segura de catálogo/stock legado de account_pool/code_pool.
-- En producción: borra productos viejos sin pedidos y sus dependencias de catálogo/stock.
-- Si un producto viejo tiene pedidos históricos, conserva producto (soft-delete),
-- variante e ítems para no romper integridad referencial ni historial financiero;
-- igual limpia sus unidades de stock/lotes e impide que se compre o use.
-- El borrado total de pedidos 100% viejos en local es un script aparte
-- (scripts/cleanup-old-pool-local.mjs) ejecutado tras dump.

-- 1) Unidades de stock y lotes de importación de variantes viejas (catálogo/stock).
DELETE FROM stock_units su
USING product_variants v, products p
WHERE su.variant_id = v.id
  AND v.product_id = p.id
  AND p.manual_fulfillment_type IN ('account_pool', 'code_pool');

DELETE FROM stock_import_batches b
USING product_variants v, products p
WHERE b.variant_id = v.id
  AND v.product_id = p.id
  AND p.manual_fulfillment_type IN ('account_pool', 'code_pool');

-- 2) Imágenes y vínculos a categorías de productos viejos.
DELETE FROM product_images pi
USING products p
WHERE pi.product_id = p.id
  AND p.manual_fulfillment_type IN ('account_pool', 'code_pool');

DELETE FROM product_categories pc
USING products p
WHERE pc.product_id = p.id
  AND p.manual_fulfillment_type IN ('account_pool', 'code_pool');

-- 3) Variantes viejas que ningún pedido referencia: se borran.
DELETE FROM product_variants v
USING products p
WHERE v.product_id = p.id
  AND p.manual_fulfillment_type IN ('account_pool', 'code_pool')
  AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.variant_id = v.id);

-- 4) Productos viejos que quedaron sin variantes: se borran.
DELETE FROM products p
WHERE p.manual_fulfillment_type IN ('account_pool', 'code_pool')
  AND NOT EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id);

-- 5) Restos con historial: producto soft-deleted/oculto y variantes deshabilitadas.
UPDATE product_variants v
SET is_enabled = false,
    updated_at = now()
FROM products p
WHERE v.product_id = p.id
  AND p.manual_fulfillment_type IN ('account_pool', 'code_pool');

UPDATE products p
SET deleted_at = COALESCE(p.deleted_at, now()),
    status = 'hidden',
    updated_at = now()
WHERE p.manual_fulfillment_type IN ('account_pool', 'code_pool');

-- migrate:down

-- DESTRUCTIVO e irreversible: se limpiaron filas de stock_units, stock_import_batches,
-- product_images, product_categories, product_variants y products. Restaurar desde el
-- dump previo tomado antes de aplicar esta migración.
SELECT 1;
