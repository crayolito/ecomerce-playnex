import "server-only";
import type { HomeContent } from "../../../../data/home-editable.types";
import { DEFAULT_STORE_CURRENCY, type StoreCurrency } from "../../../lib/currency/store-currency";
import type { Queryable } from "../../../lib/db/queryable";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { describeError, logEvent } from "../../../lib/log/app-log";
import type { SessionDTO } from "../../../lib/session/types";
import { validateHomeContent } from "../content/validate";
import { resolveDestinationsBatch, queryPublishedPageSlugs } from "./destinations";
import { resolveHomeView, type HomeViewData } from "./home-view";
import { safeLogMessage } from "./home-view-helpers";

export type HomePreviewResult =
  | {
      kind: "ok";
      view: HomeViewData;
      source: { version: number | null; status: string | null };
      currency: StoreCurrency;
    }
  | { kind: "not_found" };

export type LoadHomePreviewInput = {
  version: number | null;
  session: SessionDTO;
  db: Queryable;
  currency?: StoreCurrency;
  cloudName?: string;
  currentYear?: number;
  logger?: typeof logEvent;
};

type VersionRow = { version: number; status: string; content: unknown };

/**
 * Lectura directa (sin `unstable_cache` ni `getPublishedHome`) de la versión a
 * previsualizar: `?version=N` exacta, o draft vigente > publicada > default.
 * La pública jamás llama a este módulo.
 */
export async function loadHomePreview(
  input: LoadHomePreviewInput,
): Promise<HomePreviewResult> {
  const logger = input.logger ?? logEvent;
  const currency = input.currency ?? DEFAULT_STORE_CURRENCY;

  let row: VersionRow | null = null;
  if (input.version !== null) {
    const result = await input.db.query<VersionRow>(
      `SELECT v.version, v.status, v.content
       FROM storefront_pages p
       JOIN page_versions v ON v.page_id = p.id
       WHERE p.slug = 'home' AND v.version = $1`,
      [input.version],
    );
    row = result.rows[0] ?? null;
    if (!row) return { kind: "not_found" };
  } else {
    const result = await input.db.query<VersionRow>(
      `SELECT v.version, v.status, v.content
       FROM storefront_pages p
       JOIN page_versions v ON v.page_id = p.id
       WHERE p.slug = 'home' AND v.status IN ('draft', 'published')
       ORDER BY (v.status = 'draft') DESC, v.version DESC
       LIMIT 1`,
    );
    row = result.rows[0] ?? null;
  }

  let content: HomeContent | null = null;
  if (row) {
    const parsed = validateHomeContent(row.content);
    if (parsed.ok) content = parsed.value;
    else {
      logger("error", "home.preview.invalid_content", {
        correlationId: newCorrelationId(),
        version: row.version,
        message: safeLogMessage(new Error("contenido almacenado inválido")),
      });
    }
  }

  const view = await resolveHomeView({
    db: input.db,
    content,
    sourceVersion: row?.version ?? null,
    session: input.session,
    currency,
    cloudName: input.cloudName ?? process.env.CLOUDINARY_CLOUD_NAME,
    currentYear: input.currentYear ?? new Date().getFullYear(),
    logger,
    resolveDestinations: (destinations) =>
      resolveDestinationsBatch(input.db, destinations, {
        pageLookup: (slugs) => queryPublishedPageSlugs(input.db, slugs),
        logger,
      }),
  });

  return {
    kind: "ok",
    view,
    source: { version: row?.version ?? null, status: row?.status ?? null },
    currency,
  };
}

export function describePreviewError(error: unknown): string {
  return safeLogMessage(describeError(error));
}
