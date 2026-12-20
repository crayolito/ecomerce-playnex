import type { RelatedProduct, RequiredField } from "../../../../data/product-detail.types";
import { isValidSlug } from "../../category-listing/lib/catalog-queries";
import { resolveCover, type CoverRow } from "../../category-listing/lib/cover-url";
import { categoryDisplayName } from "../../category-listing/lib/category-labels";
import { parseInputSchema } from "./input-schema";
import type { Queryable } from "./price-fx";

/** Lecturas de la PDP sin importes: el precio por variante lo resuelve `resolveUnitPrice`. */

export const RELATED_PRODUCTS_LIMIT = 8;
const HERO_IMAGE_FALLBACK_SIZE = { width: 1200, height: 800 };
const RELATED_IMAGE_FALLBACK_SIZE = { width: 640, height: 480 };

export type ShellVariant = {
  id: string;
  name: string;
  isAvailable: boolean;
  /** `null` si el `input_schema` guardado no cumple v1: la variante no se puede vender. */
  requiredFields: RequiredField[] | null;
};

export type ProductShell = {
  id: string;
  slug: string;
  name: string;
  categoryName: string | null;
  categoryImageUrl: string | null;
  description: string;
  descriptionHtml: string | null;
  howItWorks: string;
  howItWorksHtml: string | null;
  howItWorksTitle: string | null;
  terms: string;
  termsHtml: string | null;
  termsTitle: string | null;
  imageSrc: string;
  imageAlt: string;
  imageWidth: number;
  imageHeight: number;
  variants: ShellVariant[];
};

type ProductRow = CoverRow & {
  id: string;
  slug: string;
  title: string;
  manual_fulfillment_type: string | null;
  description: string | null;
  description_html: string | null;
  requirements: string | null;
  requirements_html: string | null;
  requirements_title: string | null;
  instructions: string | null;
  instructions_html: string | null;
  instructions_title: string | null;
  category_id: string | null;
  category_name: string | null;
  category_image_url: string | null;
};

type VariantRow = {
  id: string;
  name: string;
  input_schema: unknown;
  is_available: boolean;
};

type RelatedRow = CoverRow & {
  id: string;
  slug: string;
  title: string;
  category_name: string | null;
};

const COVER_LATERAL = `
  LEFT JOIN LATERAL (
    SELECT i.public_id, i.version, i.width, i.height
    FROM product_images i
    WHERE i.product_id = p.id
    ORDER BY i.is_cover DESC, i.position, i.created_at, i.id
    LIMIT 1
  ) cover ON true`;

function normalizeOptionalHtml(value: string | null): string | null {
  return value === null || value === "" ? null : value;
}

function normalizeOptionalTitle(value: string | null): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function toRequiredFields(raw: unknown, allowNumber: boolean): RequiredField[] | null {
  const parsed = parseInputSchema(raw, { allowNumber });
  if (!parsed.ok) return null;
  return parsed.fields.map((field) => ({
    id: field.key,
    label: field.label,
    required: field.required,
    inputType: field.type,
    ...(field.placeholder ? { placeholder: field.placeholder } : {}),
  }));
}

/**
 * `null` si el slug es inválido, el producto/categoría no es visible o no tiene variantes
 * habilitadas (la página responde 404).
 */
export async function queryProductShell(
  db: Queryable,
  slug: string,
  cloudName: string | undefined,
): Promise<{ shell: ProductShell; categoryId: string | null } | null> {
  if (!isValidSlug(slug)) return null;

  const product = await db.query<ProductRow>(
    `SELECT p.id, p.slug, p.title, p.manual_fulfillment_type, p.description, p.description_html, p.requirements, p.instructions,
            p.requirements_html, p.requirements_title, p.instructions_html, p.instructions_title,
            p.category_id, c.name AS category_name, c.image_url AS category_image_url,
            cover.public_id, cover.version, cover.width, cover.height
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     ${COVER_LATERAL}
     WHERE p.slug = $1 AND p.deleted_at IS NULL AND p.status = 'active'
       AND (p.category_id IS NULL OR (c.deleted_at IS NULL AND c.status = 'active'))`,
    [slug],
  );
  const row = product.rows[0];
  if (!row) return null;

  const variants = await db.query<VariantRow>(
    `SELECT v.id, v.name, v.input_schema, COALESCE(a.is_available, false) AS is_available
     FROM product_variants v
     LEFT JOIN v_variant_availability a ON a.variant_id = v.id
     WHERE v.product_id = $1 AND v.deleted_at IS NULL AND v.is_enabled
     ORDER BY v.position, v.created_at, v.id`,
    [row.id],
  );
  if (variants.rows.length === 0) return null;

  const cover = resolveCover(row, cloudName, HERO_IMAGE_FALLBACK_SIZE);
  return {
    categoryId: row.category_id,
    shell: {
      id: row.id,
      slug: row.slug,
      name: row.title,
      categoryName: row.category_name,
      categoryImageUrl: row.category_image_url,
      description: row.description ?? "",
      descriptionHtml: row.description_html ?? null,
      howItWorks: row.instructions ?? "",
      howItWorksHtml: normalizeOptionalHtml(row.instructions_html),
      howItWorksTitle: normalizeOptionalTitle(row.instructions_title),
      terms: row.requirements ?? "",
      termsHtml: normalizeOptionalHtml(row.requirements_html),
      termsTitle: normalizeOptionalTitle(row.requirements_title),
      imageSrc: cover.src,
      imageAlt: row.title,
      imageWidth: cover.width,
      imageHeight: cover.height,
      variants: variants.rows.map((variant) => ({
        id: variant.id,
        name: variant.name,
        isAvailable: variant.is_available,
        requiredFields: toRequiredFields(
          variant.input_schema,
          row.manual_fulfillment_type === "manual_topup",
        ),
      })),
    },
  };
}

/** Otros productos visibles de la misma categoría; sin categoría no hay relacionados. */
export async function queryRelatedProducts(
  db: Queryable,
  input: { productId: string; categoryId: string | null; cloudName: string | undefined },
): Promise<RelatedProduct[]> {
  if (input.categoryId === null) return [];

  const result = await db.query<RelatedRow>(
    `SELECT p.id, p.slug, p.title, c.name AS category_name,
            cover.public_id, cover.version, cover.width, cover.height
     FROM products p
     JOIN categories c ON c.id = p.category_id AND c.deleted_at IS NULL AND c.status = 'active'
     ${COVER_LATERAL}
     WHERE p.category_id = $1 AND p.id <> $2
       AND p.deleted_at IS NULL AND p.status = 'active'
       AND EXISTS (
         SELECT 1 FROM product_variants v
         WHERE v.product_id = p.id AND v.deleted_at IS NULL AND v.is_enabled)
     ORDER BY p.position, lower(p.title), p.id
     LIMIT $3`,
    [input.categoryId, input.productId, RELATED_PRODUCTS_LIMIT],
  );

  return result.rows.map((row) => {
    const cover = resolveCover(row, input.cloudName, RELATED_IMAGE_FALLBACK_SIZE);
    return {
      id: row.id,
      slug: row.slug,
      name: row.title,
      category: row.category_name ? categoryDisplayName(row.category_name) : "",
      imageSrc: cover.src,
      imageAlt: row.title,
      imageWidth: cover.width,
      imageHeight: cover.height,
    };
  });
}
