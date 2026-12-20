import "server-only";
import type { Queryable } from "../../../lib/db/queryable";
import { getPool } from "../../../lib/db/pool";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { logEvent } from "../../../lib/log/app-log";
import { resolveCover, type CoverRow } from "../../category-listing/lib/cover-url";
import type { AuthGameArt } from "../../../../data/auth-pages.types";

const AUTH_GAME_LIMIT = 4;
const AUTH_GAME_FALLBACK = { width: 640, height: 800 };
const LOGO_SRC = "/brand/logo.jpeg";

type AuthGameRow = CoverRow & {
  id: string;
  slug: string;
  title: string;
};

type QueryableLike = Pick<Queryable, "query">;

async function queryAuthGames(db: QueryableLike): Promise<AuthGameRow[]> {
  const result = await db.query<AuthGameRow>(
    `SELECT p.id, p.slug, p.title,
            cover.public_id, cover.version, cover.width, cover.height
     FROM products p
     JOIN categories c ON c.id = p.category_id
     JOIN LATERAL (
       SELECT i.public_id, i.version, i.width, i.height
       FROM product_images i
       WHERE i.product_id = p.id
       ORDER BY i.is_cover DESC, i.position, i.created_at, i.id
       LIMIT 1
     ) cover ON true
     WHERE p.deleted_at IS NULL AND p.status = 'active'
       AND c.deleted_at IS NULL AND c.status = 'active'
       AND cover.public_id IS NOT NULL AND cover.public_id <> $1
     ORDER BY p.is_featured DESC, p.position, lower(p.title), p.id
     LIMIT 16`,
    [LOGO_SRC],
  );

  const seen = new Set<string>();
  const unique: AuthGameRow[] = [];
  for (const row of result.rows) {
    if (unique.length >= AUTH_GAME_LIMIT) break;
    const key = row.title.split(" ")[0]?.toLowerCase() ?? row.id;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(row);
  }
  return unique;
}

/**
 * Arte real de hasta 4 juegos populares para el panel brand de login/registro.
 * Cualquier fallo degrade a lista vacía; el panel muestra solo el mensaje.
 */
export async function loadAuthGameArt(
  cloudName: string | undefined = process.env.CLOUDINARY_CLOUD_NAME,
): Promise<AuthGameArt[]> {
  try {
    const rows = await queryAuthGames(getPool());
    return rows.map((row) => {
      const cover = resolveCover(row, cloudName, AUTH_GAME_FALLBACK);
      return {
        id: row.id,
        name: row.title,
        href: `/productos/${row.slug}`,
        imageSrc: cover.src === LOGO_SRC ? null : cover.src,
      };
    });
  } catch (error) {
    logEvent("error", "auth.games.error", {
      correlationId: newCorrelationId(),
      message: error instanceof Error ? error.message : "unknown_error",
    });
    return [];
  }
}
