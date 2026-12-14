import "server-only";
import { unstable_cache } from "next/cache";
import {
  CONTENT_CACHE_TTL_SECONDS,
  CONTENT_PAGES_TAG,
} from "../../../lib/cache/content-tags";
import { getPool } from "../../../lib/db/pool";
import type { Queryable } from "../../../lib/db/queryable";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { LEGAL_LINK_LABELS } from "../../../lib/html/constants";
import { describeError, logEvent } from "../../../lib/log/app-log";
import type { ContentPageCacheFactory } from "./published-page";

export type LegalPageSlug = "terminos" | "privacidad";

export type PublishedLegalLink = {
  slug: LegalPageSlug;
  label: "Términos" | "Privacidad";
  href: `/${LegalPageSlug}`;
};

export const LEGAL_LINKS_QUERY =
  "SELECT slug, title FROM content_pages WHERE slug IN ('terminos','privacidad') AND status='published' ORDER BY slug";

type LegalLinkRow = { slug: string; title: string };

function toLegalLink(row: LegalLinkRow): PublishedLegalLink | null {
  if (row.slug !== "terminos" && row.slug !== "privacidad") return null;
  const slug: LegalPageSlug = row.slug;
  return {
    slug,
    label: LEGAL_LINK_LABELS[slug],
    href: `/${slug}`,
  };
}

export async function queryPublishedLegalLinks(
  db: Queryable,
): Promise<PublishedLegalLink[]> {
  const result = await db.query<LegalLinkRow>(LEGAL_LINKS_QUERY);
  const links: PublishedLegalLink[] = [];
  for (const row of result.rows) {
    const link = toLegalLink(row);
    if (link) links.push(link);
  }
  return links;
}

function safeLogMessage(error: unknown): string {
  return describeError(error).replace(/<[^>]*>/g, " ").replace(/[<>]/g, "");
}

export async function loadPublishedLegalLinks({
  query,
  logger = logEvent,
}: {
  query: () => Promise<PublishedLegalLink[]>;
  logger?: typeof logEvent;
}): Promise<PublishedLegalLink[]> {
  try {
    return await query();
  } catch (error) {
    logger("error", "content.legal_links.error", {
      correlationId: newCorrelationId(),
      message: safeLogMessage(error),
    });
    return [];
  }
}

export function createLegalLinksReader({
  db,
  cacheImpl = unstable_cache,
  logger = logEvent,
}: {
  db: Queryable;
  cacheImpl?: ContentPageCacheFactory;
  logger?: typeof logEvent;
}): () => Promise<PublishedLegalLink[]> {
  const cached = cacheImpl(
    () => queryPublishedLegalLinks(db),
    ["content-legal-links"],
    {
      tags: [CONTENT_PAGES_TAG],
      revalidate: CONTENT_CACHE_TTL_SECONDS,
    },
  );
  return () => loadPublishedLegalLinks({ query: cached, logger });
}

export async function getPublishedLegalLinks(): Promise<PublishedLegalLink[]> {
  return createLegalLinksReader({ db: getPool() })();
}
