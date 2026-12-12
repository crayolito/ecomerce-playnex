import type { Queryable } from "../../entrega";

/**
 * Espejo del catálogo del proveedor (`provider_variants`). El sync NUNCA publica
 * (INV-8): no toca `is_enabled` ni `products.status`.
 */

export type ProviderVariantUpsert = {
  externalPriceId: string;
  externalProductId: string | null;
  externalTitle: string | null;
  externalName: string | null;
  /** Costo canónico en USD (`numeric(14,4)` como string). */
  cost: string;
  stock: number | null;
  isActive: boolean;
  additionalFields: Record<string, unknown> | null;
  raw: Record<string, unknown> | null;
  costSourceAmount: string | null;
  costSourceCurrency: "USD" | "CREDITS" | null;
  /** Categorías del proveedor (AC-CAT-1); `[]` si no vino ninguna. */
  categoryExternalIds: string[];
  /** Resultado del validador puro (AC-VAL-2); se recalcula en cada sync. */
  validationStatus: "valid" | "invalid";
  validationReasons: Array<{ code: string; field: string }>;
};

/**
 * Upsert por lote (`jsonb_to_recordset`, una sola query): el costo y el origen
 * se actualizan juntos, y `missing_since` se limpia para lo que volvió a verse.
 */
export async function upsertProviderVariants(
  db: Queryable,
  provider: string,
  rows: ProviderVariantUpsert[],
): Promise<number> {
  if (rows.length === 0) return 0;
  const payload = JSON.stringify(
    rows.map((row) => ({
      external_price_id: row.externalPriceId,
      external_product_id: row.externalProductId,
      external_title: row.externalTitle,
      external_name: row.externalName,
      currency: "USD",
      cost: row.cost,
      stock: row.stock,
      is_active: row.isActive,
      additional_fields: row.additionalFields,
      raw: row.raw,
      cost_source_amount: row.costSourceAmount,
      cost_source_currency: row.costSourceCurrency,
      category_external_ids: row.categoryExternalIds,
      validation_status: row.validationStatus,
      validation_reasons: row.validationReasons,
    })),
  );
  const result = await db.query(
    `INSERT INTO provider_variants AS pv
       (provider, external_price_id, external_product_id, external_title, external_name,
        currency, cost, stock, is_active, additional_fields, raw,
        cost_source_amount, cost_source_currency, category_external_ids,
        validation_status, validation_reasons, validated_at, last_seen_at, missing_since)
     SELECT $1, x.external_price_id, x.external_product_id, x.external_title, x.external_name,
            COALESCE(x.currency, 'USD'), x.cost, x.stock, x.is_active, x.additional_fields, x.raw,
            x.cost_source_amount, x.cost_source_currency, x.category_external_ids,
            x.validation_status, x.validation_reasons, now(), now(), NULL
     FROM jsonb_to_recordset($2::jsonb) AS x(
       external_price_id text, external_product_id text, external_title text,
       external_name text, currency text, cost numeric, stock integer, is_active boolean,
       additional_fields jsonb, raw jsonb, cost_source_amount numeric,
       cost_source_currency text, category_external_ids text[], validation_status text,
       validation_reasons jsonb)
     ON CONFLICT (provider, external_price_id) DO UPDATE SET
       external_product_id = EXCLUDED.external_product_id,
       external_title = EXCLUDED.external_title,
       external_name = EXCLUDED.external_name,
       cost = EXCLUDED.cost,
       stock = EXCLUDED.stock,
       is_active = EXCLUDED.is_active,
       additional_fields = EXCLUDED.additional_fields,
       raw = EXCLUDED.raw,
       cost_source_amount = EXCLUDED.cost_source_amount,
       cost_source_currency = EXCLUDED.cost_source_currency,
       category_external_ids = EXCLUDED.category_external_ids,
       validation_status = EXCLUDED.validation_status,
       validation_reasons = EXCLUDED.validation_reasons,
       validated_at = now(),
       last_seen_at = now(),
       missing_since = NULL,
       updated_at = now()`,
    [provider, payload],
  );
  return result.rowCount ?? 0;
}

/** Lo que ya no aparece se marca, no se borra (el histórico de precios queda). */
export async function markMissingVariants(
  db: Queryable,
  provider: string,
  seenExternalIds: string[],
): Promise<number> {
  const result = await db.query(
    `UPDATE provider_variants
     SET missing_since = now(), updated_at = now()
     WHERE provider = $1 AND missing_since IS NULL
       AND external_price_id <> ALL($2::text[])`,
    [provider, seenExternalIds],
  );
  return result.rowCount ?? 0;
}

/**
 * Propaga el costo USD del espejo a las variantes vinculadas (design §3.2).
 * `cost_amount`/`cost_currency` van juntos (`ck_variant_cost_pair`).
 */
export async function propagateCostsToProductVariants(
  db: Queryable,
  provider: string,
): Promise<number> {
  const result = await db.query(
    `UPDATE product_variants v
     SET cost_amount = pv.cost, cost_currency = 'USD', updated_at = now()
     FROM provider_variants pv
     WHERE v.provider_variant_id = pv.id
       AND pv.provider = $1
       AND pv.missing_since IS NULL
       AND (v.cost_amount IS DISTINCT FROM pv.cost OR v.cost_currency IS DISTINCT FROM 'USD')`,
    [provider],
  );
  return result.rowCount ?? 0;
}
