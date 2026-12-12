-- 0020_provider_catalog_keyset.sql — Índice del listado keyset del catálogo
-- espejo (specs/admin-proveedores, AC-CAT-2). Aditiva y reversible: solo un
-- índice de expresión que acompaña el ORDER BY (COALESCE(title,''), price_id).

-- migrate:up

CREATE INDEX IF NOT EXISTS ix_provider_variants_catalog_order
  ON provider_variants (provider, (COALESCE(external_title, '')), external_price_id);

-- migrate:down

DROP INDEX IF EXISTS ix_provider_variants_catalog_order;
