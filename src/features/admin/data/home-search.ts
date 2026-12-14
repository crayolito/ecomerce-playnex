import "server-only";
import { resolveCover, type CoverRow } from "../../category-listing/lib/cover-url";
import type { Queryable } from "../../../lib/db/queryable";

export type HomeSearchProduct = {
  id: string;
  title: string;
  slug: string;
  status: string;
  category: string | null;
  isFeatured: boolean;
  image: { src: string; width: number; height: number };
};

type SearchProductRow = CoverRow & {
  id: string;
  title: string;
  slug: string;
  status: string;
  category_name: string | null;
  is_featured: boolean;
};

const EDITOR_IMAGE_FALLBACK = { width: 640, height: 480 } as const;

function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export async function readHomeProductSearch(
  db: Queryable,
  input: { q: string; limit: number },
): Promise<HomeSearchProduct[]> {
  const pattern = `%${escapeLike(input.q)}%`;
  const result = await db.query<SearchProductRow>(
    `SELECT p.id::text AS id, p.title, p.slug, p.status, p.is_featured,
            c.name AS category_name,
            cover.public_id, cover.version, cover.width, cover.height
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id AND c.deleted_at IS NULL
     LEFT JOIN LATERAL (
       SELECT i.public_id, i.version, i.width, i.height
       FROM product_images i
       WHERE i.product_id = p.id
       ORDER BY i.is_cover DESC, i.position, i.created_at, i.id
       LIMIT 1
     ) cover ON true
     WHERE p.deleted_at IS NULL
       AND (p.title ILIKE $1 ESCAPE '\\' OR p.slug ILIKE $1 ESCAPE '\\')
     ORDER BY lower(p.title), p.id
     LIMIT $2`,
    [pattern, input.limit],
  );
  return result.rows.map((row) => {
    const cover = resolveCover(
      row,
      process.env.CLOUDINARY_CLOUD_NAME,
      EDITOR_IMAGE_FALLBACK,
    );
    return {
      id: row.id,
      title: row.title,
      slug: row.slug,
      status: row.status,
      category: row.category_name,
      isFeatured: row.is_featured,
      image: { src: cover.src, width: cover.width, height: cover.height },
    };
  });
}
