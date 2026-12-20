import "server-only";
import type { Queryable } from "../../../lib/db/queryable";
import { categoryDisplayName } from "../../category-listing/lib/category-labels";
import {
  COVER_PLACEHOLDER,
  resolveCategoryImage,
  resolveCover,
  resolveProductCover,
  type CoverRow,
} from "../../category-listing/lib/cover-url";
import {
  PRODUCT_COVER_IMAGE_URL_SQL,
  PRODUCT_VISIBLE_SQL,
  coverCategoryLateralJoinSql,
  productLinkedToCategoryCondition,
} from "../../category-listing/lib/product-category-sql";
import { newCorrelationId } from "../../../lib/errors/correlation";
import type { logEvent } from "../../../lib/log/app-log";
import type {
  ResolvedCategoryTile,
  ResolvedHeroGameTile,
} from "./home-view-types";
import { safeLogMessage } from "./home-view-helpers";
import { categoryIconForSlug, categoryIconFromDb } from "../lib/category-icons";

const CATEGORY_TILE_FALLBACK = { width: 640, height: 800 };
const HERO_GAME_LIMIT = 5;
const CATEGORY_TILE_LIMIT = 6;

type OperationalInput = {
  db: Queryable;
  cloudName?: string | undefined;
};

type CategoryTileRow = CoverRow & {
  id: string;
  slug: string;
  name: string;
  icon: string | null;
  category_image_url: string | null;
  product_count: number;
};

type HeroGameRow = CoverRow & {
  id: string;
  slug: string;
  title: string;
  category_image_url: string | null;
};

type OperationalResult = {
  categoryTiles: ResolvedCategoryTile[];
  heroGames: ResolvedHeroGameTile[];
};

/**
 * Datos operativos del Home en 2 queries batcheadas (sin N+1):
 * - Tiles de categoría con la portada real de un producto activo de esa categoría.
 * - Arte real de hasta 5 juegos destacados distintos para la banda del hero.
 * Cualquier fallo degrada a listas vacías y se loguea; el Home no se cae.
 */
export async function resolveOperationalHome(
  input: OperationalInput,
  logger: typeof logEvent,
): Promise<OperationalResult> {
  try {
    const [categoryRows, heroRows] = await Promise.all([
      queryCategoryTiles(input.db),
      queryHeroGames(input.db),
    ]);
    return {
      categoryTiles: categoryRows
        .filter((row) => Number(row.product_count) > 0)
        .slice(0, CATEGORY_TILE_LIMIT)
        .map((row) => {
          const cover = resolveCover(
            { ...row, public_id: row.public_id },
            input.cloudName,
            CATEGORY_TILE_FALLBACK,
          );
          const hasProductArt = row.public_id !== null && cover.src !== COVER_PLACEHOLDER.src;
          const categoryArt = resolveCategoryImage(row.category_image_url, CATEGORY_TILE_FALLBACK);
          const image = hasProductArt ? cover : categoryArt;
          const label = categoryDisplayName(row.name);
          return {
            id: row.id,
            label,
            href: `/categoria/${row.slug}`,
            imageSrc: image?.src ?? null,
            imageAlt: label,
            productCount: Number(row.product_count),
            icon: categoryIconFromDb(row.icon) ?? categoryIconForSlug(row.slug, label),
          };
        }),
      heroGames: heroRows.map((row) => {
        const cover = resolveProductCover(row, input.cloudName, CATEGORY_TILE_FALLBACK);
        return {
          id: row.id,
          name: row.title,
          href: `/productos/${row.slug}`,
          imageSrc: cover.src,
          imageAlt: row.title,
        };
      }),
    };
  } catch (error) {
    logger("error", "home.operational.error", {
      correlationId: newCorrelationId(),
      message: safeLogMessage(error),
    });
    return { categoryTiles: [], heroGames: [] };
  }
}

async function queryCategoryTiles(db: Queryable): Promise<CategoryTileRow[]> {
  const result = await db.query<CategoryTileRow>(
    `SELECT c.id, c.slug, c.name, c.icon, c.image_url AS category_image_url,
            cover.public_id, cover.version, cover.width, cover.height,
            (SELECT count(*) FROM products p
              WHERE p.deleted_at IS NULL AND p.status = 'active'
                AND ${productLinkedToCategoryCondition("c")})::int AS product_count
     FROM categories c
     LEFT JOIN LATERAL (
       SELECT i.public_id, i.version, i.width, i.height
       FROM products p
       JOIN product_images i ON i.product_id = p.id
       WHERE p.deleted_at IS NULL AND p.status = 'active'
         AND ${productLinkedToCategoryCondition("c")}
       ORDER BY p.is_featured DESC, i.is_cover DESC, p.position, i.position, i.id
       LIMIT 1
     ) cover ON true
     WHERE c.deleted_at IS NULL AND c.status = 'active'
     ORDER BY c.position, lower(c.name), c.id`,
  );
  return result.rows;
}

async function queryHeroGames(db: Queryable): Promise<HeroGameRow[]> {
  const result = await db.query<HeroGameRow>(
    `SELECT p.id, p.slug, p.title,
            ${PRODUCT_COVER_IMAGE_URL_SQL} AS category_image_url,
            cover.public_id, cover.version, cover.width, cover.height
     FROM products p
     ${coverCategoryLateralJoinSql("c")}
     LEFT JOIN LATERAL (
       SELECT i.public_id, i.version, i.width, i.height
       FROM product_images i
       WHERE i.product_id = p.id
       ORDER BY i.is_cover DESC, i.position, i.created_at, i.id
       LIMIT 1
     ) cover ON true
     WHERE ${PRODUCT_VISIBLE_SQL}
       AND p.is_featured
       AND c.id IS NOT NULL
       AND (cover.public_id IS NOT NULL OR ${PRODUCT_COVER_IMAGE_URL_SQL} IS NOT NULL)
     ORDER BY p.position, lower(p.title), p.id
     LIMIT $1`,
    [HERO_GAME_LIMIT * 2],
  );
  const seenCategories = new Set<string>();
  const unique: HeroGameRow[] = [];
  for (const row of result.rows) {
    if (unique.length >= HERO_GAME_LIMIT) break;
    const key = row.title.split(" ")[0]?.toLowerCase() ?? row.id;
    if (seenCategories.has(key)) continue;
    seenCategories.add(key);
    unique.push(row);
  }
  return unique.length > 0 ? unique : result.rows.slice(0, HERO_GAME_LIMIT);
}
