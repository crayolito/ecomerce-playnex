import "server-only";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import {
  PAGE_FIXED_MAP,
} from "../../../../data/home-editable";
import type { Destination } from "../../../../data/home-editable.types";
import {
  CONTENT_CACHE_TTL_SECONDS,
  CONTENT_PAGES_TAG,
} from "../../../lib/cache/content-tags";
import { getPool } from "../../../lib/db/pool";
import type { Queryable } from "../../../lib/db/queryable";
import { describeError, logEvent } from "../../../lib/log/app-log";
import {
  UUID_RE,
  isPageKey,
  isSafeHttpsUrl,
} from "../content/schema";

const PAGE_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type ResolvedDestination =
  | { type: "none"; href: null }
  | { type: "broken"; href: null }
  | {
      type: "product";
      href: string;
      productId: string;
      slug: string;
      visible: boolean;
      soldOut: boolean;
    }
  | { type: "category"; href: string; categoryId: string; slug: string }
  | { type: "page"; href: string }
  | { type: "url"; href: string; external: true; rel: "noopener noreferrer" };

type ProductRow = {
  id: string;
  slug: string;
  visible: boolean;
  has_available: boolean;
};
type CategoryRow = { id: string; slug: string };

function broken(): ResolvedDestination {
  return { type: "broken", href: null };
}

async function queryProducts(
  db: Queryable,
  ids: string[],
): Promise<Map<string, ProductRow>> {
  const result = await db.query<ProductRow>(
    `SELECT p.id, p.slug,
            (p.deleted_at IS NULL AND p.status = 'active'
             AND (p.category_id IS NULL OR (c.id IS NOT NULL AND c.deleted_at IS NULL AND c.status = 'active'))
             AND count(v.id) > 0) AS visible,
            COALESCE(bool_or(COALESCE(a.is_available, false)), false) AS has_available
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     LEFT JOIN product_variants v ON v.product_id = p.id AND v.deleted_at IS NULL AND v.is_enabled
     LEFT JOIN v_variant_availability a ON a.variant_id = v.id
     WHERE p.id = ANY($1::uuid[])
     GROUP BY p.id, c.id`,
    [ids],
  );
  return new Map(result.rows.map((row) => [row.id, row]));
}

async function queryCategories(
  db: Queryable,
  ids: string[],
): Promise<Map<string, CategoryRow>> {
  const result = await db.query<CategoryRow>(
    `SELECT id, slug FROM categories
     WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL AND status = 'active'`,
    [ids],
  );
  return new Map(result.rows.map((row) => [row.id, row]));
}

export async function queryPublishedPageSlugs(
  db: Queryable,
  slugs: string[],
): Promise<string[]> {
  const result = await db.query<{ slug: string }>(
    `SELECT slug FROM content_pages
     WHERE slug = ANY($1::text[]) AND status = 'published'`,
    [slugs],
  );
  return result.rows.map((row) => row.slug);
}

const cachedPublishedPageSlugs = unstable_cache(
  async (slugsKey: string): Promise<string[]> =>
    queryPublishedPageSlugs(getPool(), slugsKey.split(",").filter(Boolean)),
  ["home-destination-pages"],
  {
    tags: [CONTENT_PAGES_TAG],
    revalidate: CONTENT_CACHE_TTL_SECONDS,
  },
);

async function lookupPublishedPageSlugsFromCache(slugs: string[]): Promise<string[]> {
  const key = [...slugs].sort().join(",");
  if (key.length === 0) return [];
  return cachedPublishedPageSlugs(key);
}

export type ResolveDestinationsOptions = {
  /** Inyectable en tests; por defecto consulta `content_pages` con tag content-pages. */
  pageLookup?: (slugs: string[]) => Promise<string[]>;
  logger?: typeof logEvent;
};

/**
 * Resuelve un lote de destinos con consultas batcheadas (≤1 query por tipo con
 * IDs presentes; dedupe de IDs) y sin N+1. Reglas de visibilidad de Catálogo:
 * producto activo/no borrado/categoría activa/≥1 variante habilitada; categoría
 * activa/no borrada; `page` mapa fijo o `content_pages` publicada; URL https
 * revalidada; `none` sin href. Cualquier destino roto queda `broken` (el render
 * oculta el ítem, nunca 404).
 */
export async function resolveDestinationsBatch(
  db: Queryable,
  inputs: readonly Destination[],
  options: ResolveDestinationsOptions = {},
): Promise<ResolvedDestination[]> {
  if (inputs.length === 0) return [];

  const productIds = new Set<string>();
  const categoryIds = new Set<string>();
  const dynamicPageSlugs = new Set<string>();

  for (const input of inputs) {
    if (input.type === "product" && UUID_RE.test(input.productId)) {
      productIds.add(input.productId);
    } else if (input.type === "category" && UUID_RE.test(input.categoryId)) {
      categoryIds.add(input.categoryId);
    } else if (
      input.type === "page" &&
      isPageKey(input.page) &&
      !Object.prototype.hasOwnProperty.call(PAGE_FIXED_MAP, input.page)
    ) {
      dynamicPageSlugs.add(input.page);
    }
  }

  const products = productIds.size
    ? await queryProducts(db, [...productIds])
    : new Map<string, ProductRow>();
  const categories = categoryIds.size
    ? await queryCategories(db, [...categoryIds])
    : new Map<string, CategoryRow>();

  const pageSlugs = [...dynamicPageSlugs];
  let publishedPages = new Set<string>();
  if (pageSlugs.length > 0) {
    const lookup = options.pageLookup ?? ((slugs) => queryPublishedPageSlugs(db, slugs));
    const found = await lookup(pageSlugs);
    publishedPages = new Set(found);
  }

  return inputs.map((input): ResolvedDestination => {
    switch (input.type) {
      case "none":
        return { type: "none", href: null };
      case "url": {
        if (!isSafeHttpsUrl(input.url)) return broken();
        return {
          type: "url",
          href: input.url,
          external: true,
          rel: "noopener noreferrer",
        };
      }
      case "product": {
        if (!UUID_RE.test(input.productId)) return broken();
        const row = products.get(input.productId);
        if (!row || !row.visible) return broken();
        return {
          type: "product",
          href: `/productos/${row.slug}`,
          productId: row.id,
          slug: row.slug,
          visible: true,
          soldOut: !row.has_available,
        };
      }
      case "category": {
        if (!UUID_RE.test(input.categoryId)) return broken();
        const row = categories.get(input.categoryId);
        if (!row) return broken();
        return {
          type: "category",
          href: `/categoria/${row.slug}`,
          categoryId: row.id,
          slug: row.slug,
        };
      }
      case "page": {
        if (!isPageKey(input.page)) return broken();
        if (Object.prototype.hasOwnProperty.call(PAGE_FIXED_MAP, input.page)) {
          return { type: "page", href: PAGE_FIXED_MAP[input.page] };
        }
        if (!PAGE_SLUG_RE.test(input.page)) return broken();
        if (!publishedPages.has(input.page)) return broken();
        return { type: "page", href: `/${input.page}` };
      }
      default:
        return broken();
    }
  });
}

const resolvedForRequest = cache(
  async (serializedInputs: string): Promise<ResolvedDestination[]> => {
    let inputs: Destination[];
    try {
      inputs = JSON.parse(serializedInputs) as Destination[];
    } catch (error) {
      logEvent("error", "home.destinations.invalid_batch", {
        message: describeError(error),
      });
      return [];
    }
    return resolveDestinationsBatch(getPool(), inputs, {
      pageLookup: lookupPublishedPageSlugsFromCache,
    });
  },
);

/**
 * Entrada request-time: deduplica por contenido del lote con `React.cache`.
 * Los destinos son datos del content ya validado (no input de request directo).
 */
export async function resolveDestinations(
  inputs: readonly Destination[],
): Promise<ResolvedDestination[]> {
  if (inputs.length === 0) return [];
  return resolvedForRequest(JSON.stringify(inputs));
}
