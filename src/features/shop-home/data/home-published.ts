import "server-only";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import {
  HOME_CACHE_KEY_PARTS,
  HOME_CACHE_TTL_SECONDS,
  HOME_PUBLISHED_TAG,
} from "../../../lib/cache/home-tags";
import { getPool } from "../../../lib/db/pool";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { describeError, logEvent } from "../../../lib/log/app-log";
import type { HomePublishedContent } from "../../../../data/home-editable.types";
import { validateHomeContent } from "../content/validate";

export type PublishedHomeRow = {
  version: number;
  content: unknown;
  published_at: Date | string;
};

/** Contrato mínimo de lectura que cumplen `Pool`/`PoolClient` y los dobles de test. */
export type HomePublishedQueryable = {
  query(queryText: string): Promise<{ rows: PublishedHomeRow[] }>;
};

export type HomeCacheFactory = <T>(
  fn: () => Promise<T>,
  keyParts: string[],
  options: { tags: string[]; revalidate: number },
) => () => Promise<T>;

function toIso(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

function safeLogMessage(error: unknown): string {
  return describeError(error).replace(/<[^>]*>/g, " ").replace(/[<>]/g, "");
}

export async function queryPublishedHomeRow(
  db: HomePublishedQueryable,
): Promise<PublishedHomeRow | null> {
  const result = await db.query(
    `SELECT v.version, v.content, v.published_at
     FROM storefront_pages p
     JOIN page_versions v ON v.page_id = p.id
     WHERE p.slug = 'home' AND v.status = 'published'
     ORDER BY v.version DESC
     LIMIT 1`,
  );
  return result.rows[0] ?? null;
}

/**
 * Lee y valida la versión publicada de `home`. Lanza si la BD falla (el wrapper
 * de caché decide qué loguear y nunca cachea el fallo); contenido inválido se
 * loguea y devuelve null.
 */
export async function loadPublishedHome(
  db: HomePublishedQueryable,
  logger: typeof logEvent = logEvent,
): Promise<HomePublishedContent | null> {
  const row = await queryPublishedHomeRow(db);
  if (!row) return null;

  const parsed = validateHomeContent(row.content);
  if (!parsed.ok) {
    logger("error", "home.content.invalid", {
      correlationId: newCorrelationId(),
      version: row.version,
      errorCount: parsed.errors.length,
      firstPath: parsed.errors[0]?.path ?? null,
    });
    return null;
  }

  return {
    version: row.version,
    content: parsed.value,
    publishedAt: toIso(row.published_at),
  };
}

/**
 * Lector con caché por tag. El try/catch vive FUERA del callback de
 * `unstable_cache`: un fallo de BD no se convierte en un `null` cacheado por
 * 300s, sino que se loguea y el siguiente request reintenta.
 */
export function createPublishedHomeReader({
  db,
  cacheImpl = unstable_cache,
  logger = logEvent,
}: {
  db: HomePublishedQueryable;
  cacheImpl?: HomeCacheFactory;
  logger?: typeof logEvent;
}): () => Promise<HomePublishedContent | null> {
  const cached = cacheImpl(
    () => loadPublishedHome(db, logger),
    [...HOME_CACHE_KEY_PARTS],
    {
      tags: [HOME_PUBLISHED_TAG],
      revalidate: HOME_CACHE_TTL_SECONDS,
    },
  );

  return async (): Promise<HomePublishedContent | null> => {
    try {
      return await cached();
    } catch (error) {
      logger("error", "home.published.error", {
        correlationId: newCorrelationId(),
        message: safeLogMessage(error),
      });
      return null;
    }
  };
}

/**
 * Lectura pública request-time: deduplica por request con `React.cache` y
 * cachea el contenido publicado (sin importes) con tag `home:published`.
 * Devuelve null si no hay publicada o si falla la BD (el llamador usa
 * DEFAULT_HOME_CONTENT; el sitio no se cae por su chrome).
 */
const readPublishedHomeForRequest = cache(
  async (): Promise<HomePublishedContent | null> =>
    createPublishedHomeReader({ db: getPool() })(),
);

export async function getPublishedHome(): Promise<HomePublishedContent | null> {
  return readPublishedHomeForRequest();
}
