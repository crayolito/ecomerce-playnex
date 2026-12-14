import "server-only";
import { unstable_cache } from "next/cache";
import {
  CONTENT_CACHE_TTL_SECONDS,
  CONTENT_PAGES_TAG,
  contentPageTag,
} from "../../../lib/cache/content-tags";
import { getPool } from "../../../lib/db/pool";
import type { Queryable } from "../../../lib/db/queryable";
import { newCorrelationId } from "../../../lib/errors/correlation";
import {
  PAGE_SLUG_MAX_LENGTH,
  SLUG_RE,
  isReservedSlug,
} from "../../../lib/html/constants";
import { sanitizePageHtml } from "../../../lib/html/sanitize";
import { logEvent } from "../../../lib/log/app-log";

export type PublishedContentPage = {
  slug: string;
  title: string;
  html: string;
  version: number;
  publishedAt: string;
};

export type PublishedPageRow = {
  slug: string;
  title: string;
  html: string;
  version: number;
  published_at: Date | string;
};

export type ContentPageCacheFactory = <T>(
  fn: () => Promise<T>,
  keyParts: string[],
  options: { tags: string[]; revalidate: number },
) => () => Promise<T>;

const isValidSlug = (slug: string): boolean =>
  typeof slug === "string" &&
  slug.length > 0 &&
  slug.length <= PAGE_SLUG_MAX_LENGTH &&
  SLUG_RE.test(slug) &&
  !isReservedSlug(slug);

export async function queryPublishedPageRow(
  db: Queryable,
  slug: string,
): Promise<PublishedPageRow | null> {
  const result = await db.query<PublishedPageRow>(
    `SELECT p.slug, v.title, v.html, v.version, v.created_at AS published_at
     FROM content_pages p
     JOIN content_page_versions v ON v.id = p.published_version_id
     WHERE p.slug = $1 AND p.status = 'published'
     LIMIT 1`,
    [slug],
  );
  return result.rows[0] ?? null;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export async function loadPublishedContentPage(
  db: Queryable,
  slug: string,
  logger: typeof logEvent = logEvent,
): Promise<PublishedContentPage | null> {
  if (!isValidSlug(slug)) return null;
  const row = await queryPublishedPageRow(db, slug);
  if (!row) return null;
  let clean: string;
  try {
    const result = sanitizePageHtml(row.html);
    if (!result.ok) {
      logger("error", "content.page.render_error", {
        correlationId: newCorrelationId(),
        slug,
        reason: result.code,
      });
      return null;
    }
    clean = result.html;
  } catch {
    logger("error", "content.page.render_error", {
      correlationId: newCorrelationId(),
      slug,
      reason: "sanitize_exception",
    });
    return null;
  }
  return {
    slug: row.slug,
    title: row.title,
    html: clean,
    version: row.version,
    publishedAt: toIso(row.published_at),
  };
}

export function createPublishedPageReader({
  db,
  cacheImpl = unstable_cache,
  logger = logEvent,
}: {
  db: Queryable;
  cacheImpl?: ContentPageCacheFactory;
  logger?: typeof logEvent;
}): (slug: string) => Promise<PublishedContentPage | null> {
  return async (slug: string): Promise<PublishedContentPage | null> => {
    if (!isValidSlug(slug)) return null;
    const cached = cacheImpl(
      () => loadPublishedContentPage(db, slug, logger),
      ["content-page", slug],
      {
        tags: [CONTENT_PAGES_TAG, contentPageTag(slug)],
        revalidate: CONTENT_CACHE_TTL_SECONDS,
      },
    );
    return cached();
  };
}

export async function getPublishedContentPage(
  slug: string,
): Promise<PublishedContentPage | null> {
  if (!isValidSlug(slug)) return null;
  return createPublishedPageReader({ db: getPool() })(slug);
}
