import type { CatalogCardProduct } from "../../../../data/shop-home.types";
import type { Queryable } from "../../product-detail/lib/price-fx";
import { resolveProductCover, type CoverRow } from "./cover-url";
import { categoryDisplayName } from "./category-labels";
import { plainExcerpt } from "../../../lib/html/plain-text";
import {
  PRODUCT_COVER_IMAGE_URL_SQL,
  PRODUCT_VISIBLE_SQL,
  coverCategoryLateralJoinSql,
  productCategorySlugCondition,
} from "./product-category-sql";

/**
 * Lecturas de catálogo de la tienda (sin importes: el precio lo resuelve `resolveUnitPrice`).
 * Visible = producto activo, no borrado, categoría activa (o sin categoría) y ≥1 variante habilitada.
 */

export const CATALOG_PAGE_SIZE = 12;
export const CATALOG_MAX_PAGE = 500;
const DESCRIPTION_EXCERPT_CHARS = 160;
const CARD_IMAGE_FALLBACK_SIZE = { width: 640, height: 480 };

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SLUG_MAX_LENGTH = 120;

export function isValidSlug(value: string): boolean {
  return value.length > 0 && value.length <= SLUG_MAX_LENGTH && SLUG_RE.test(value);
}

/** Página llega sin validar (query string): se acota a un entero ≥1. */
export function parsePageParam(raw: string | string[] | undefined): number {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || !/^\d{1,6}$/.test(value)) return 1;
  const page = Number(value);
  return page >= 1 && page <= CATALOG_MAX_PAGE ? page : 1;
}

export type CatalogCategory = { id: string; slug: string; name: string; description?: string };

export type CatalogPage = {
  items: CatalogCardProduct[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export type CatalogPageOptions = {
  page: number;
  pageSize?: number;
  /** Slug ya validado; `null` = todas las categorías. */
  categorySlug?: string | null;
  /** Término de búsqueda ya saneado; `null` = sin filtro de texto. */
  q?: string | null;
  featuredOnly?: boolean;
  cloudName: string | undefined;
};

export const CATALOG_SEARCH_MAX_LENGTH = 80;
export const CATALOG_SEARCH_MIN_LENGTH = 2;
export const CATALOG_SEARCH_SUGGESTIONS = 5;

/**
 * Sanea `q` de la query string: colapsa espacios, recorta y acota el largo.
 * Devuelve `null` cuando no hay término útil o es más corto que el mínimo.
 */
export function parseSearchQuery(raw: string | string[] | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const normalized = value?.replace(/\s+/g, " ").trim() ?? "";
  if (normalized.length < CATALOG_SEARCH_MIN_LENGTH) return null;
  return normalized.slice(0, CATALOG_SEARCH_MAX_LENGTH);
}

/** Escapa `%`, `_` y `\` para usar el término dentro de `ILIKE ... ESCAPE '\'`. */
function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

const ELIGIBLE_PRODUCTS_CTE = `
  eligible AS (
    SELECT p.id, p.slug, p.title, p.description, p.position,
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
           bool_or(COALESCE(a.is_available, false)) AS is_available
    FROM products p
    ${coverCategoryLateralJoinSql("c")}
    JOIN product_variants v ON v.product_id = p.id AND v.deleted_at IS NULL AND v.is_enabled
    LEFT JOIN v_variant_availability a ON a.variant_id = v.id
    WHERE ${PRODUCT_VISIBLE_SQL}
      AND ($1::text IS NULL OR ${productCategorySlugCondition("$1")})
      AND (NOT $2::boolean OR p.is_featured)
      AND (
        $3::text IS NULL
        OR p.title ILIKE $3::text ESCAPE '\\'
        OR COALESCE(p.description, '') ILIKE $3::text ESCAPE '\\'
        OR p.slug ILIKE $3::text ESCAPE '\\'
      )
    GROUP BY p.id, c.id, c.name, c.slug
  )`;

type CardRow = CoverRow & {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  category_name: string | null;
  category_slug: string | null;
  category_image_url: string | null;
  variant_ids: string[];
  is_available: boolean;
};

function excerpt(text: string | null): string | null {
  return plainExcerpt(text, DESCRIPTION_EXCERPT_CHARS);
}

function toCard(row: CardRow, cloudName: string | undefined): CatalogCardProduct {
  const cover = resolveProductCover(row, cloudName, CARD_IMAGE_FALLBACK_SIZE);
  return {
    id: row.id,
    slug: row.slug,
    name: row.title,
    description: excerpt(row.description),
    categoryName: row.category_name === null ? null : categoryDisplayName(row.category_name),
    categorySlug: row.category_slug,
    imageSrc: cover.src,
    imageAlt: row.title,
    imageWidth: cover.width,
    imageHeight: cover.height,
    isAvailable: row.is_available,
    variantIds: row.variant_ids,
  };
}

export async function queryCatalogPage(
  db: Queryable,
  options: CatalogPageOptions,
): Promise<CatalogPage> {
  const pageSize = options.pageSize ?? CATALOG_PAGE_SIZE;
  const categorySlug = options.categorySlug ?? null;
  const featuredOnly = options.featuredOnly ?? false;
  const term = options.q?.trim() ? options.q.trim() : null;
  const filterParams = [categorySlug, featuredOnly, term ? likePattern(term) : null];

  const count = await db.query<{ total: string }>(
    `WITH ${ELIGIBLE_PRODUCTS_CTE} SELECT count(*)::text AS total FROM eligible`,
    filterParams,
  );
  const total = Number(count.rows[0].total);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, options.page), totalPages);

  const rows = await db.query<CardRow>(
    `WITH ${ELIGIBLE_PRODUCTS_CTE}
     SELECT e.id, e.slug, e.title, e.description, e.category_name, e.category_slug,
            e.category_image_url, e.variant_ids, e.is_available,
            cover.public_id, cover.version, cover.width, cover.height
     FROM eligible e
     LEFT JOIN LATERAL (
       SELECT i.public_id, i.version, i.width, i.height
       FROM product_images i
       WHERE i.product_id = e.id
       ORDER BY i.is_cover DESC, i.position, i.created_at, i.id
       LIMIT 1
     ) cover ON true
     ORDER BY e.position, lower(e.title), e.id
     LIMIT $4 OFFSET $5`,
    [...filterParams, pageSize, (page - 1) * pageSize],
  );

  return {
    items: rows.rows.map((row) => toCard(row, options.cloudName)),
    page,
    pageSize,
    total,
    totalPages,
  };
}

export type CatalogSearchSuggestion = {
  id: string;
  slug: string;
  name: string;
  categoryName: string | null;
  imageSrc: string;
  imageAlt: string;
  isAvailable: boolean;
};

export type CatalogSearchResult = {
  items: CatalogSearchSuggestion[];
  total: number;
};

/**
 * Búsqueda rápida del header: Top N productos elegibles que matchean `q`.
 * Solo devuelve campos públicos de tarjeta (sin precio ni datos internos).
 */
export async function queryCatalogSearch(
  db: Queryable,
  options: { q: string; limit?: number; cloudName: string | undefined },
): Promise<CatalogSearchResult> {
  const term = options.q.trim();
  if (!term) return { items: [], total: 0 };
  const limit = Math.min(
    Math.max(1, options.limit ?? CATALOG_SEARCH_SUGGESTIONS),
    20,
  );
  const pattern = likePattern(term);

  const count = await db.query<{ total: string }>(
    `WITH ${ELIGIBLE_PRODUCTS_CTE} SELECT count(*)::text AS total FROM eligible`,
    [null, false, pattern],
  );

  const rows = await db.query<CardRow>(
    `WITH ${ELIGIBLE_PRODUCTS_CTE}
     SELECT e.id, e.slug, e.title, e.description, e.category_name, e.category_slug,
            e.category_image_url, e.variant_ids, e.is_available,
            cover.public_id, cover.version, cover.width, cover.height
     FROM eligible e
     LEFT JOIN LATERAL (
       SELECT i.public_id, i.version, i.width, i.height
       FROM product_images i
       WHERE i.product_id = e.id
       ORDER BY i.is_cover DESC, i.position, i.created_at, i.id
       LIMIT 1
     ) cover ON true
     ORDER BY
       (lower(e.title) = lower($4::text)) DESC,
       (lower(e.title) LIKE lower($4::text) || '%') DESC,
       e.position, lower(e.title), e.id
     LIMIT $5`,
    [null, false, pattern, term, limit],
  );

  return {
    items: rows.rows.map((row) => {
      const cover = resolveProductCover(row, options.cloudName, CARD_IMAGE_FALLBACK_SIZE);
      return {
        id: row.id,
        slug: row.slug,
        name: row.title,
        categoryName: row.category_name === null ? null : categoryDisplayName(row.category_name),
        imageSrc: cover.src,
        imageAlt: row.title,
        isAvailable: row.is_available,
      };
    }),
    total: Number(count.rows[0].total),
  };
}

export async function queryActiveCategories(db: Queryable): Promise<CatalogCategory[]> {
  const result = await db.query<CatalogCategory>(
    `SELECT id, slug, name
     FROM categories
     WHERE deleted_at IS NULL AND status = 'active'
     ORDER BY position, lower(name), id`,
  );
  return result.rows.map((row) => ({ ...row, name: categoryDisplayName(row.name) }));
}

/** `null` si el slug es inválido, no existe, está oculta o borrada (la página responde 404). */
export async function queryCategoryBySlug(
  db: Queryable,
  slug: string,
): Promise<CatalogCategory | null> {
  if (!isValidSlug(slug)) return null;
  const result = await db.query<CatalogCategory & { description: string | null }>(
    `SELECT id, slug, name, description
     FROM categories
     WHERE slug = $1 AND deleted_at IS NULL AND status = 'active'`,
    [slug],
  );
  const row = result.rows[0];
  if (!row) return null;
  const description = row.description?.trim();
  return {
    id: row.id,
    slug: row.slug,
    name: categoryDisplayName(row.name),
    ...(description ? { description } : {}),
  };
}
