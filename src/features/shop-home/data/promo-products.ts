import "server-only";
import type { Queryable } from "../../../lib/db/queryable";
import { resolveProductCover, type CoverRow } from "../../category-listing/lib/cover-url";
import { plainExcerpt } from "../../../lib/html/plain-text";
import {
  PRODUCT_COVER_IMAGE_URL_SQL,
  coverCategoryLateralJoinSql,
  PRODUCT_VISIBLE_SQL,
} from "../../category-listing/lib/product-category-sql";
import type { ResolvedPromoProduct } from "./home-view-types";

const CARD_IMAGE_FALLBACK_SIZE = { width: 640, height: 480 };
const DESCRIPTION_EXCERPT_CHARS = 160;

type PromoProductRow = CoverRow & {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  category_name: string | null;
  category_slug: string | null;
  category_image_url: string | null;
  variant_ids: string[];
  is_available: boolean;
  created_at: string;
  sales_30d: number;
};

function excerpt(text: string | null): string | null {
  return plainExcerpt(text, DESCRIPTION_EXCERPT_CHARS);
}

function toProduct(
  row: PromoProductRow,
  cloudName: string | undefined,
): ResolvedPromoProduct {
  const cover = resolveProductCover(row, cloudName, CARD_IMAGE_FALLBACK_SIZE);
  return {
    id: row.id,
    slug: row.slug,
    name: row.title,
    description: excerpt(row.description),
    categoryName: row.category_name,
    categorySlug: row.category_slug,
    imageSrc: cover.src,
    imageAlt: row.title,
    imageWidth: cover.width,
    imageHeight: cover.height,
    isAvailable: row.is_available,
    variantIds: row.variant_ids,
    createdAt: row.created_at,
    sales30d: row.sales_30d,
  };
}

const ELIGIBLE_SELECT = `
  SELECT p.id, p.slug, p.title, p.description, p.created_at,
         c.name AS category_name, c.slug AS category_slug,
         ${PRODUCT_COVER_IMAGE_URL_SQL} AS category_image_url,
         CASE
           WHEN p.manual_fulfillment_type IN ('account_pool', 'code_pool')
             AND bool_and(v.fulfillment_type IN ('manual_chat', 'own_stock'))
           THEN ARRAY[(
             array_agg(
               v.id::text
               ORDER BY COALESCE(a.is_available, false) DESC, v.position, v.created_at, v.id
             )
           )[1]]
           ELSE array_agg(v.id::text ORDER BY v.position, v.created_at, v.id)
         END AS variant_ids,
         bool_or(COALESCE(a.is_available, false)) AS is_available,
         max(sales.units)::int AS sales_30d,
         cover.public_id, cover.version, cover.width, cover.height
  FROM products p
  ${coverCategoryLateralJoinSql("c")}
  JOIN product_variants v ON v.product_id = p.id AND v.deleted_at IS NULL AND v.is_enabled
  LEFT JOIN v_variant_availability a ON a.variant_id = v.id
  LEFT JOIN LATERAL (
    SELECT COALESCE(SUM(oi.quantity), 0)::int AS units
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    JOIN product_variants sv ON sv.id = oi.variant_id
    WHERE sv.product_id = p.id
      AND o.status IN ('paid', 'fulfilling', 'completed')
      AND o.paid_at IS NOT NULL
      AND o.paid_at >= now() - interval '30 days'
  ) sales ON true
  LEFT JOIN LATERAL (
    SELECT i.public_id, i.version, i.width, i.height
    FROM product_images i
    WHERE i.product_id = p.id
    ORDER BY i.is_cover DESC, i.position, i.created_at, i.id
    LIMIT 1
  ) cover ON true
  WHERE ${PRODUCT_VISIBLE_SQL}
`;

const GROUP_ORDER = `
  GROUP BY p.id, p.created_at, c.id, c.name, c.slug,
           cover.public_id, cover.version, cover.width, cover.height
`;

/** Productos de promoción visibles por lote (1 query, sin N+1). Agotados se conservan. */
export async function queryPromoProductsByIds(
  db: Queryable,
  ids: readonly string[],
  cloudName: string | undefined,
): Promise<ResolvedPromoProduct[]> {
  if (ids.length === 0) return [];
  const result = await db.query<PromoProductRow>(
    `${ELIGIBLE_SELECT} AND p.id = ANY($1::uuid[])
     ${GROUP_ORDER}
     ORDER BY p.position, lower(p.title), p.id`,
    [ids],
  );
  return result.rows.map((row) => toProduct(row, cloudName));
}

/** Bootstrap cuando no hay versión publicada: destacados reales de la BD (sin mocks). */
export async function queryFeaturedPromoProducts(
  db: Queryable,
  cloudName: string | undefined,
  limit: number,
): Promise<ResolvedPromoProduct[]> {
  const result = await db.query<PromoProductRow>(
    `${ELIGIBLE_SELECT} AND p.is_featured
     ${GROUP_ORDER}
     ORDER BY p.position, lower(p.title), p.id
     LIMIT $1`,
    [limit],
  );
  return result.rows.map((row) => toProduct(row, cloudName));
}
