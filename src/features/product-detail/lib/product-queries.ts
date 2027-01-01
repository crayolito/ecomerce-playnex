import type { RelatedProduct, RequiredField } from "../../../../data/product-detail.types";
import { isValidSlug } from "../../category-listing/lib/catalog-queries";
import { resolveProductCover, type CoverRow } from "../../category-listing/lib/cover-url";
import { categoryDisplayName } from "../../category-listing/lib/category-labels";
import {
  PRODUCT_ACTIVE_CATEGORY_IDS_SQL,
  PRODUCT_COVER_IMAGE_URL_SQL,
  PRODUCT_VISIBLE_SQL,
  coverCategoryLateralJoinSql,
  productInCategoryIdsCondition,
} from "../../category-listing/lib/product-category-sql";
import { parseInputSchema } from "./input-schema";
import { buyerVariantVisibility, isInternalPoolProductType } from "../../../lib/catalog/buyer-variant";
import type { Queryable } from "./price-fx";

/** Lecturas de la PDP sin importes: el precio por variante lo resuelve `resolveUnitPrice`. */

export const RELATED_PRODUCTS_LIMIT = 8;
const HERO_IMAGE_FALLBACK_SIZE = { width: 1200, height: 800 };
const RELATED_IMAGE_FALLBACK_SIZE = { width: 640, height: 480 };

export type ShellVariant = {
  id: string;
  name: string;
  isAvailable: boolean;
  /** Hidden unit variants of Accounts/Codes sell one unit per line. */
  maxQuantity?: number;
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
  /** Campos del comprador del producto (heredados por todas las variantes); `null` = schema inválido. */
  requiredFields: RequiredField[] | null;
  variants: ShellVariant[];
  hideVariant?: boolean;
};

type ProductRow = CoverRow & {
  id: string;
  slug: string;
  title: string;
  manual_fulfillment_type: string | null;
  input_schema: unknown;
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
  category_ids: string[] | null;
};

type VariantRow = {
  id: string;
  name: string;
  is_available: boolean;
  fulfillment_type: string;
};

type RelatedRow = CoverRow & {
  id: string;
  slug: string;
  title: string;
  category_name: string | null;
  category_image_url: string | null;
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
    ...(field.options
      ? {
          options: field.options.map((option) => ({ value: option.value, label: option.label })),
        }
      : {}),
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
): Promise<{ shell: ProductShell; categoryId: string | null; categoryIds: string[] } | null> {
  if (!isValidSlug(slug)) return null;

  const product = await db.query<ProductRow>(
    `SELECT p.id, p.slug, p.title, p.manual_fulfillment_type, p.input_schema,
            p.description, p.description_html, p.requirements, p.instructions,
            p.requirements_html, p.requirements_title, p.instructions_html, p.instructions_title,
            c.id AS category_id, c.name AS category_name,
            ${PRODUCT_COVER_IMAGE_URL_SQL} AS category_image_url,
            ${PRODUCT_ACTIVE_CATEGORY_IDS_SQL} AS category_ids,
            cover.public_id, cover.version, cover.width, cover.height
     FROM products p
     ${coverCategoryLateralJoinSql("c")}
     ${COVER_LATERAL}
     WHERE p.slug = $1 AND ${PRODUCT_VISIBLE_SQL}`,
    [slug],
  );
  const row = product.rows[0];
  if (!row) return null;

  const variants = await db.query<VariantRow>(
    `SELECT v.id, v.name, v.fulfillment_type, COALESCE(a.is_available, false) AS is_available
     FROM product_variants v
     LEFT JOIN v_variant_availability a ON a.variant_id = v.id
     WHERE v.product_id = $1 AND v.deleted_at IS NULL AND v.is_enabled
     ORDER BY v.position, v.created_at, v.id`,
    [row.id],
  );
  if (variants.rows.length === 0) return null;

  const cover = resolveProductCover(row, cloudName, HERO_IMAGE_FALLBACK_SIZE);
  const requiredFields = toRequiredFields(
    row.input_schema,
    row.manual_fulfillment_type === "manual_topup",
  );
  // Hidden Accounts/Codes variants: the buyer buys the first enabled available variant by
  // admin position; when all are sold out the first enabled one still renders as out of stock.
  const allHiddenPool =
    isInternalPoolProductType(row.manual_fulfillment_type) &&
    variants.rows.every(
      (variant) =>
        buyerVariantVisibility(row.manual_fulfillment_type, variant.fulfillment_type).hideVariant === true,
    );
  const hidden = allHiddenPool
    ? (variants.rows.find((variant) => variant.is_available) ?? variants.rows[0])
    : null;
  const resolvedVariants: Array<VariantRow & { maxQuantity?: number }> = hidden
    ? [
        {
          ...hidden,
          ...(hidden.fulfillment_type === "own_stock" ? { maxQuantity: 1 } : {}),
        },
      ]
    : variants.rows;
  return {
    categoryId: row.category_id,
    categoryIds: row.category_ids ?? [],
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
      requiredFields,
      // With several visible variants the selector must stay, or the buyer could not choose.
      ...(allHiddenPool
        ? { hideVariant: true }
        : variants.rows.length === 1
          ? buyerVariantVisibility(row.manual_fulfillment_type, variants.rows[0].fulfillment_type)
          : {}),
      variants: resolvedVariants.map((variant) => ({
        id: variant.id,
        name: variant.name,
        isAvailable: variant.is_available,
        ...(variant.maxQuantity !== undefined ? { maxQuantity: variant.maxQuantity } : {}),
        // Las variantes heredan los campos del comprador del producto.
        requiredFields,
      })),
    },
  };
}

/** Otros productos visibles que comparten alguna categoría activa con el producto. */
export async function queryRelatedProducts(
  db: Queryable,
  input: { productId: string; categoryIds: readonly string[]; cloudName: string | undefined },
): Promise<RelatedProduct[]> {
  if (input.categoryIds.length === 0) return [];

  const result = await db.query<RelatedRow>(
    `SELECT p.id, p.slug, p.title, c.name AS category_name,
            ${PRODUCT_COVER_IMAGE_URL_SQL} AS category_image_url,
            cover.public_id, cover.version, cover.width, cover.height
     FROM products p
     ${coverCategoryLateralJoinSql("c")}
     ${COVER_LATERAL}
     WHERE ${productInCategoryIdsCondition("$1")} AND p.id <> $2
       AND ${PRODUCT_VISIBLE_SQL}
       AND EXISTS (
         SELECT 1 FROM product_variants v
         WHERE v.product_id = p.id AND v.deleted_at IS NULL AND v.is_enabled)
     ORDER BY p.position, lower(p.title), p.id
     LIMIT $3`,
    [[...input.categoryIds], input.productId, RELATED_PRODUCTS_LIMIT],
  );

  return result.rows.map((row) => {
    const cover = resolveProductCover(row, input.cloudName, RELATED_IMAGE_FALLBACK_SIZE);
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
