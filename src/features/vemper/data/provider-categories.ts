import type { Queryable } from "../../entrega";

/** Taxonomía del proveedor espejada (AC-CAT-1): el admin filtra sin llamarlo en vivo. */
export type ProviderCategoryRow = {
  provider: string;
  externalId: string;
  name: string | null;
  slug: string | null;
  state: boolean | null;
  productCount: number | null;
};

/**
 * Upsert por lote de la taxonomía. `product_count` refleja el último sync; una
 * categoría que el proveedor deja de devolver se conserva (no se borra historia).
 */
export async function upsertProviderCategories(
  db: Queryable,
  provider: string,
  rows: ProviderCategoryRow[],
): Promise<number> {
  if (rows.length === 0) return 0;
  const payload = JSON.stringify(
    rows.map((row) => ({
      external_id: row.externalId,
      name: row.name,
      slug: row.slug,
      state: row.state,
      product_count: row.productCount,
    })),
  );
  const result = await db.query(
    `INSERT INTO provider_categories AS pc
       (provider, external_id, name, slug, state, product_count, last_seen_at)
     SELECT $1, x.external_id, x.name, x.slug, x.state, x.product_count, now()
     FROM jsonb_to_recordset($2::jsonb) AS x(
       external_id text, name text, slug text, state boolean, product_count integer)
     ON CONFLICT (provider, external_id) DO UPDATE SET
       name = EXCLUDED.name,
       slug = EXCLUDED.slug,
       state = EXCLUDED.state,
       product_count = EXCLUDED.product_count,
       last_seen_at = now()`,
    [provider, payload],
  );
  return result.rowCount ?? 0;
}

export async function listProviderCategories(
  db: Queryable,
  provider: string,
): Promise<ProviderCategoryRow[]> {
  const result = await db.query<{
    external_id: string;
    name: string | null;
    slug: string | null;
    state: boolean | null;
    product_count: number | null;
  }>(
    `SELECT external_id, name, slug, state, product_count
     FROM provider_categories
     WHERE provider = $1
     ORDER BY name NULLS LAST, external_id`,
    [provider],
  );
  return result.rows.map((row) => ({
    provider,
    externalId: row.external_id,
    name: row.name,
    slug: row.slug,
    state: row.state,
    productCount: row.product_count,
  }));
}
