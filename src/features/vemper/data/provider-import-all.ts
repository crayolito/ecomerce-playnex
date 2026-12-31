import type { Queryable } from "../../entrega";
import type { BulkImportMirrorItem } from "../domain/import-all-decision";

/**
 * Lecturas/escrituras del import masivo («Traer todos los productos»).
 *
 * - Relee el espejo completo del proveedor; la UI nunca manda títulos, costos
 *   ni estados.
 * - Categorías locales: se reutiliza por nombre/slug (sin duplicar) y una
 *   categoría nueva del proveedor nace `status='hidden'`, nunca activa.
 * - No se toca ninguna columna editable por el admin de un producto existente
 *   (título, descripción, estado, precios, imágenes). Lo único que se asigna
 *   a un producto existente es su categoría si estaba vacía (`category_id IS NULL`).
 */

export async function loadAllMirrorItems(
  db: Queryable,
  provider: string,
): Promise<BulkImportMirrorItem[]> {
  const result = await db.query<{
    id: string;
    provider: string;
    external_price_id: string;
    external_product_id: string | null;
    external_title: string | null;
    external_name: string | null;
    cost: string;
    stock: number | null;
    additional_fields: Record<string, unknown> | null;
    raw: Record<string, unknown> | null;
    validation_status: BulkImportMirrorItem["validationStatus"];
    missing_since: string | null;
    is_active: boolean;
    category_external_ids: string[];
    linked_variants: string;
  }>(
    `SELECT pv.id, pv.provider, pv.external_price_id, pv.external_product_id,
            pv.external_title, pv.external_name, pv.cost, pv.stock,
            pv.additional_fields, pv.raw, pv.validation_status, pv.missing_since,
            pv.is_active, pv.category_external_ids,
            (SELECT count(*) FROM product_variants v
             WHERE v.provider_variant_id = pv.id AND v.deleted_at IS NULL) AS linked_variants
       FROM provider_variants pv
      WHERE pv.provider = $1
      ORDER BY pv.external_title NULLS LAST, pv.external_price_id`,
    [provider],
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
    categoryExternalIds: row.category_external_ids ?? [],
    stock: row.stock,
  }));
}

/**
 * Categoría local existente que corresponde a una categoría del proveedor:
 * primero por `slug`, después por nombre (case-insensitive). `null` = hay que
 * crearla.
 */
export async function findLocalCategoryForProvider(
  db: Queryable,
  input: { slug: string; name: string | null },
): Promise<string | null> {
  const result = await db.query<{ id: string }>(
    `SELECT id FROM categories
      WHERE deleted_at IS NULL
        AND (slug = $1 OR ($2::text IS NOT NULL AND lower(name) = lower($2)))
      ORDER BY (slug = $1) DESC, created_at
      LIMIT 1`,
    [input.slug, input.name],
  );
  return result.rows[0]?.id ?? null;
}

/** Slug libre en `categories` con sufijo ante colisión. */
export async function uniqueCategorySlug(db: Queryable, base: string): Promise<string> {
  const result = await db.query<{ slug: string }>(
    `SELECT slug FROM categories WHERE deleted_at IS NULL AND (slug = $1 OR slug ~ $2)`,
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

/** Categoría local nueva del proveedor: nace oculta, sin posición y con origen proveedor. */
export async function insertHiddenCategory(
  db: Queryable,
  input: { name: string; slug: string; provider: string },
): Promise<string> {
  const result = await db.query<{ id: string }>(
    `INSERT INTO categories (name, slug, status, position, origin_source, origin_provider)
     VALUES ($1, $2, 'hidden', 0, 'provider', $3)
     RETURNING id`,
    [input.name, input.slug, input.provider],
  );
  const id = result.rows[0]?.id;
  if (!id) throw new Error("import-all: categoría sin id");
  return id;
}

/**
 * Asigna la categoría a un producto existente SOLO si no tenía una: nunca pisa
 * la categoría que el admin haya elegido.
 */
export async function assignCategoryIfEmpty(
  db: Queryable,
  productId: string,
  categoryId: string,
): Promise<boolean> {
  const result = await db.query<{ assigned: number }>(
    `WITH target AS (
       UPDATE products p
          SET category_id = $2,
              cover_category_id = COALESCE(p.cover_category_id, $2)
        WHERE p.id = $1
          AND p.category_id IS NULL
          AND p.deleted_at IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM product_categories pc WHERE pc.product_id = p.id
          )
       RETURNING p.id
     ),
     link AS (
       INSERT INTO product_categories (product_id, category_id, position)
       SELECT id, $2::uuid, 0 FROM target
       ON CONFLICT (product_id, category_id) DO NOTHING
     )
     SELECT count(*)::int AS assigned FROM target`,
    [productId, categoryId],
  );
  return Number(result.rows[0]?.assigned ?? 0) > 0;
}

/**
 * Propaga el costo del espejo a las variantes ya vinculadas del proveedor
 * (cambio de costo/stock: solo campos de origen proveedor, según la política
 * de no-pisado). Nunca toca precios, estado ni textos editados por el admin.
 */
export async function propagateMirrorCosts(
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
