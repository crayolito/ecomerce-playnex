import type { Queryable } from "../../entrega";

/**
 * Listado del catálogo del proveedor con filtros **server-side** y paginación
 * keyset (AC-CAT-2). Una página = 2 queries acotadas (filas + agregados), sin
 * traer el catálogo completo ni filtrar en el cliente.
 */

export type ProviderStockFilter = "all" | "in" | "out";
export type ProviderValidationFilter = "all" | "valid" | "invalid" | "pending";

export type ProviderCatalogFilters = {
  /** `provider_categories.external_id` del proveedor. */
  categoryExternalId?: string | null;
  /** Título o `external_*_id`. */
  search?: string | null;
  /** Rango en la moneda de origen del costo (USD o créditos). */
  minPrice?: string | null;
  maxPrice?: string | null;
  stock?: ProviderStockFilter;
  validation?: ProviderValidationFilter;
  /** Keyset opaco (`title|external_price_id` en base64url). */
  cursor?: string | null;
  limit?: number;
};

export type ProviderCatalogItem = {
  id: string;
  externalPriceId: string;
  externalProductId: string | null;
  externalTitle: string | null;
  externalName: string | null;
  cost: string;
  costSourceAmount: string | null;
  costSourceCurrency: string | null;
  stock: number | null;
  isActive: boolean;
  missingSince: string | null;
  categoryExternalIds: string[];
  validationStatus: "valid" | "invalid" | "pending";
  validationReasons: Array<{ code: string; field: string }>;
  validatedAt: string | null;
  linkedVariants: number;
  /** Productos locales vinculados (para publicar/revisar desde la tabla). */
  linkedProductIds: string[];
};

export type ProviderCatalogPage = {
  items: ProviderCatalogItem[];
  nextCursor: string | null;
  /** Filas que cumplen los filtros (para "página X de N"). */
  total: number;
};

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

export function encodeCursor(title: string | null, externalPriceId: string): string {
  return Buffer.from(JSON.stringify([title, externalPriceId]), "utf8").toString("base64url");
}

export function decodeCursor(cursor: string | null | undefined): { title: string | null; id: string } | null {
  if (!cursor) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (!Array.isArray(parsed) || parsed.length !== 2) return null;
    const [title, id] = parsed;
    if (id !== null && typeof id !== "string") return null;
    if (title !== null && typeof title !== "string") return null;
    if (typeof id !== "string") return null;
    return { title, id };
  } catch {
    return null;
  }
}

export async function listProviderCatalog(
  db: Queryable,
  provider: string,
  filters: ProviderCatalogFilters,
): Promise<ProviderCatalogPage> {
  const limit = Math.min(MAX_LIMIT, Math.max(1, filters.limit ?? DEFAULT_LIMIT));
  const after = decodeCursor(filters.cursor);
  const stock = filters.stock ?? "all";
  const validation = filters.validation ?? "all";
  const search = filters.search?.trim() ? filters.search.trim() : null;

  const result = await db.query<{
    id: string;
    external_price_id: string;
    external_product_id: string | null;
    external_title: string | null;
    external_name: string | null;
    cost: string;
    cost_source_amount: string | null;
    cost_source_currency: string | null;
    stock: number | null;
    is_active: boolean;
    missing_since: string | null;
    category_external_ids: string[];
    validation_status: ProviderCatalogItem["validationStatus"];
    validation_reasons: ProviderCatalogItem["validationReasons"];
    validated_at: string | null;
    linked_variants: string;
    linked_product_ids: string[];
    total: string;
  }>(
    `SELECT pv.id, pv.external_price_id, pv.external_product_id, pv.external_title,
            pv.external_name, pv.cost::text AS cost, pv.cost_source_amount::text AS cost_source_amount,
            pv.cost_source_currency, pv.stock, pv.is_active, pv.missing_since,
            pv.category_external_ids, pv.validation_status, pv.validation_reasons,
            pv.validated_at::text AS validated_at,
            (SELECT count(*) FROM product_variants v
              WHERE v.provider_variant_id = pv.id AND v.deleted_at IS NULL) AS linked_variants,
            (SELECT coalesce(array_agg(DISTINCT v.product_id), '{}')
               FROM product_variants v
              WHERE v.provider_variant_id = pv.id AND v.deleted_at IS NULL) AS linked_product_ids,
            count(*) OVER () AS total
       FROM provider_variants pv
      WHERE pv.provider = $1
        AND ($2::text IS NULL OR $2::text = ANY(pv.category_external_ids))
        AND ($3::text IS NULL OR pv.external_title ILIKE '%' || $3 || '%'
             OR pv.external_name ILIKE '%' || $3 || '%'
             OR pv.external_price_id ILIKE '%' || $3 || '%'
             OR pv.external_product_id ILIKE '%' || $3 || '%')
        AND ($4::numeric IS NULL OR pv.cost_source_amount >= $4)
        AND ($5::numeric IS NULL OR pv.cost_source_amount <= $5)
        AND ($6::text = 'all'
             OR ($6::text = 'in' AND (pv.stock IS NULL OR pv.stock > 0))
             OR ($6::text = 'out' AND pv.stock = 0))
        AND ($7::text = 'all' OR pv.validation_status = $7)
        AND ($8::text IS NULL OR (COALESCE(pv.external_title, ''), pv.external_price_id) > ($8::text, $9::text))
      ORDER BY COALESCE(pv.external_title, ''), pv.external_price_id
      LIMIT $10`,
    [
      provider,
      filters.categoryExternalId ?? null,
      search,
      filters.minPrice ?? null,
      filters.maxPrice ?? null,
      stock,
      validation,
      after?.title ?? null,
      after?.id ?? null,
      limit + 1,
    ],
  );

  const rows = result.rows.slice(0, limit);
  const items: ProviderCatalogItem[] = rows.map((row) => ({
    id: row.id,
    externalPriceId: row.external_price_id,
    externalProductId: row.external_product_id,
    externalTitle: row.external_title,
    externalName: row.external_name,
    cost: row.cost,
    costSourceAmount: row.cost_source_amount,
    costSourceCurrency: row.cost_source_currency,
    stock: row.stock,
    isActive: row.is_active,
    missingSince: row.missing_since,
    categoryExternalIds: row.category_external_ids,
    validationStatus: row.validation_status,
    validationReasons: row.validation_reasons,
    validatedAt: row.validated_at,
    linkedVariants: Number(row.linked_variants),
    linkedProductIds: row.linked_product_ids,
  }));
  const last = items.at(-1);
  const hasMore = result.rows.length > limit;
  return {
    items,
    nextCursor: hasMore && last ? encodeCursor(last.externalTitle, last.externalPriceId) : null,
    total: Number(result.rows[0]?.total ?? "0"),
  };
}

/** Chips de validación/vínculo sobre el conjunto del proveedor (1 query). */
export async function loadProviderCatalogSummary(
  db: Queryable,
  provider: string,
): Promise<{ total: number; valid: number; invalid: number; pending: number; linked: number }> {
  const result = await db.query<{
    total: string;
    valid: string;
    invalid: string;
    pending: string;
    linked: string;
  }>(
    `SELECT count(*)::text AS total,
            count(*) FILTER (WHERE pv.validation_status = 'valid')::text AS valid,
            count(*) FILTER (WHERE pv.validation_status = 'invalid')::text AS invalid,
            count(*) FILTER (WHERE pv.validation_status = 'pending')::text AS pending,
            count(*) FILTER (WHERE EXISTS (
              SELECT 1 FROM product_variants v
               WHERE v.provider_variant_id = pv.id AND v.deleted_at IS NULL))::text AS linked
       FROM provider_variants pv
      WHERE pv.provider = $1`,
    [provider],
  );
  const row = result.rows[0];
  return {
    total: Number(row?.total ?? "0"),
    valid: Number(row?.valid ?? "0"),
    invalid: Number(row?.invalid ?? "0"),
    pending: Number(row?.pending ?? "0"),
    linked: Number(row?.linked ?? "0"),
  };
}
