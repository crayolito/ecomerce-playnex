import { isValidMarkupPct } from "../../../lib/currency/region-pricing";
import { VALIDATION_FAILED } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { Queryable } from "../../entrega";

/**
 * Escrituras del import proveedor → catálogo local (AC-CAT-3/4/5). Cada ítem se
 * crea oculto y con la marca `is_new`; publicar es otra acción.
 */

/** El espejo de un ítem listo para importar, con lo que se copia una sola vez. */
export type ImportableMirrorVariant = {
  id: string;
  provider: string;
  externalPriceId: string;
  externalProductId: string | null;
  externalTitle: string | null;
  externalName: string | null;
  cost: string;
  additionalFields: Record<string, unknown> | null;
  raw: Record<string, unknown> | null;
  validationStatus: "valid" | "invalid" | "pending";
  missingSince: string | null;
  isActive: boolean;
  linkedVariants: number;
};

export async function loadImportableVariants(
  db: Queryable,
  provider: string,
  externalPriceIds: string[],
): Promise<ImportableMirrorVariant[]> {
  if (externalPriceIds.length === 0) return [];
  const result = await db.query<{
    id: string;
    provider: string;
    external_price_id: string;
    external_product_id: string | null;
    external_title: string | null;
    external_name: string | null;
    cost: string;
    additional_fields: Record<string, unknown> | null;
    raw: Record<string, unknown> | null;
    validation_status: ImportableMirrorVariant["validationStatus"];
    missing_since: string | null;
    is_active: boolean;
    linked_variants: string;
  }>(
    `SELECT pv.id, pv.provider, pv.external_price_id, pv.external_product_id,
            pv.external_title, pv.external_name, pv.cost, pv.additional_fields, pv.raw,
            pv.validation_status, pv.missing_since, pv.is_active,
            (SELECT count(*) FROM product_variants v
             WHERE v.provider_variant_id = pv.id AND v.deleted_at IS NULL) AS linked_variants
       FROM provider_variants pv
      WHERE pv.provider = $1 AND pv.external_price_id = ANY($2::text[])
      ORDER BY pv.external_title NULLS LAST, pv.external_price_id`,
    [provider, externalPriceIds],
  );
  return result.rows.map((row) => ({
    id: row.id,
    provider: row.provider,
    externalPriceId: row.external_price_id,
    externalProductId: row.external_product_id,
    externalTitle: row.external_title,
    externalName: row.external_name,
    cost: row.cost,
    additionalFields: row.additional_fields,
    raw: row.raw,
    validationStatus: row.validation_status,
    missingSince: row.missing_since,
    isActive: row.is_active,
    linkedVariants: Number(row.linked_variants),
  }));
}

/**
 * Producto local que ya representa a este producto del proveedor: se busca por
 * `external_product_id` del espejo (AC-CRUCE-1). `null` = hay que crearlo.
 */
export async function findImportedProductId(
  db: Queryable,
  provider: string,
  externalProductId: string,
): Promise<string | null> {
  const result = await db.query<{ product_id: string }>(
    `SELECT v.product_id
       FROM product_variants v
       JOIN provider_variants pv ON pv.id = v.provider_variant_id
      WHERE pv.provider = $1 AND pv.external_product_id = $2 AND v.deleted_at IS NULL
      ORDER BY v.created_at
      LIMIT 1`,
    [provider, externalProductId],
  );
  return result.rows[0]?.product_id ?? null;
}

/** Título libre con sufijo ante colisión con otro producto activo (`uq_products_title_active`). */
export async function uniqueProductTitle(db: Queryable, base: string): Promise<string> {
  const escaped = base.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const result = await db.query<{ title: string }>(
    `SELECT lower(title) AS title FROM products
      WHERE deleted_at IS NULL
        AND (lower(title) = lower($1) OR lower(title) ~ $2)`,
    [base, `^${escaped} \\([0-9]+\\)$`],
  );
  const taken = new Set(result.rows.map((row) => row.title));
  if (!taken.has(base.toLowerCase())) return base;
  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const candidate = `${base} (${suffix})`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${base} (${Date.now()})`;
}

/** Slug libre con sufijo ante colisión (AC-CAT-3). La base ya viene normalizada. */
export async function uniqueProductSlug(db: Queryable, base: string): Promise<string> {
  const result = await db.query<{ slug: string }>(
    `SELECT slug FROM products WHERE slug = $1 OR slug ~ $2`,
    [base, `^${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-[0-9]+$`],
  );
  const taken = new Set(result.rows.map((row) => row.slug));
  if (!taken.has(base)) return base;
  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const candidate = `${base}-${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base}-${Date.now()}`;
}

export type ImportedProductInput = {
  categoryId: string | null;
  title: string;
  slug: string;
  description: string | null;
  instructions: string | null;
  isNew: boolean;
};

/** Producto oculto: nunca `active` al importar (AC-CAT-4). */
export async function insertImportedProduct(
  db: Queryable,
  input: ImportedProductInput,
): Promise<string> {
  const result = await db.query<{ id: string }>(
    `WITH product AS (
       INSERT INTO products (category_id, cover_category_id, title, slug, description, instructions, status, is_new)
       VALUES ($1, $1, $2, $3, $4, $5, 'hidden', $6)
       RETURNING id
     ),
     link AS (
       INSERT INTO product_categories (product_id, category_id, position)
       SELECT id, $1::uuid, 0 FROM product WHERE $1::uuid IS NOT NULL
       ON CONFLICT (product_id, category_id) DO NOTHING
     )
     SELECT id FROM product`,
    [
      input.categoryId,
      input.title,
      input.slug,
      input.description,
      input.instructions,
      input.isNew,
    ],
  );
  const id = result.rows[0]?.id;
  if (!id) throw new Error("import de producto sin id");
  return id;
}

export type ImportedVariantInput = {
  productId: string;
  name: string;
  providerVariantId: string;
  cost: string;
  inputSchema: unknown;
  /** Margen (%) que se copia a los 4 recargos. */
  marginPct: string;
  /** `is_enabled` de la variante; por defecto `true` (import manual/auto-import). */
  isEnabled?: boolean;
};

/**
 * Variante de proveedor habilitada, con costo del espejo y base atada al costo
 * (AC-CAT-3): el precio se deriva en cada lectura, nunca se persiste.
 */
export async function insertImportedVariant(
  db: Queryable,
  input: ImportedVariantInput,
): Promise<string> {
  const result = await db.query<{ id: string }>(
    `INSERT INTO product_variants
       (product_id, name, fulfillment_type, provider_variant_id, price_mode, list_price,
        cost_amount, cost_currency, input_schema, is_enabled,
        price_base_mode, price_base_usd, markup_bolivia_client_pct, markup_bolivia_reseller_pct, markup_foreign_client_pct, markup_foreign_reseller_pct)
     VALUES ($1, $2, 'provider_code', $3, 'commission', 0,
             $4::numeric, 'USD', $5::jsonb, $7::boolean,
             'derived', NULL, $6::numeric, $6::numeric, $6::numeric, $6::numeric)
     RETURNING id`,
    [
      input.productId,
      input.name,
      input.providerVariantId,
      input.cost,
      JSON.stringify(input.inputSchema),
      input.marginPct,
      input.isEnabled ?? true,
    ],
  );
  const id = result.rows[0]?.id;
  if (!id) throw new Error("import de variante sin id");
  if (Array.isArray(input.inputSchema) && input.inputSchema.length > 0) {
    await db.query(
      `UPDATE products
          SET input_schema = $2::jsonb
        WHERE id = $1
          AND input_schema = '[]'::jsonb
          AND (manual_fulfillment_type IS NULL OR manual_fulfillment_type = 'manual_topup')`,
      [input.productId, JSON.stringify(input.inputSchema)],
    );
  }
  return id;
}

/** Margen por defecto del import: `store_settings.default_commission_pct` (decisión de la sesión). */
export async function loadImportMarginPct(db: Queryable): Promise<string> {
  const result = await db.query<{ margin: string }>(
    `SELECT default_commission_pct::text AS margin FROM store_settings WHERE id`,
  );
  const margin = result.rows[0]?.margin ?? "0";
  // The settings column admits more than a markup can hold.
  if (!isValidMarkupPct(margin)) throw new BusinessError(VALIDATION_FAILED, "default_commission_pct fuera de 0..1000");
  return margin;
}

/** IDs del lote que YA existían en el espejo antes de este sync (AC-CAT-5). */
export async function loadExistingExternalPriceIds(
  db: Queryable,
  provider: string,
  externalPriceIds: string[],
): Promise<Set<string>> {
  if (externalPriceIds.length === 0) return new Set();
  const result = await db.query<{ external_price_id: string }>(
    `SELECT external_price_id FROM provider_variants
      WHERE provider = $1 AND external_price_id = ANY($2::text[])`,
    [provider, externalPriceIds],
  );
  return new Set(result.rows.map((row) => row.external_price_id));
}
