import "server-only";
import type { Queryable } from "../../../lib/db/queryable";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { sanitizePageHtml } from "../../../lib/html/sanitize";
import { logEvent } from "../../../lib/log/app-log";

export type PreviewContent = {
  title: string;
  html: string;
  version: number | null;
  isSnapshot: boolean;
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type DraftRow = { title: string; html: string };
type SnapshotRow = { title: string; html: string; version: number };

function sanitizePreviewHtml(
  rawHtml: string,
  logger: typeof logEvent,
  fields: Record<string, string | number | null>,
): string | null {
  try {
    const result = sanitizePageHtml(rawHtml);
    if (!result.ok) {
      logger("error", "content.preview.render_error", {
        correlationId: newCorrelationId(),
        reason: result.code,
        ...fields,
      });
      return null;
    }
    return result.html;
  } catch {
    logger("error", "content.preview.render_error", {
      correlationId: newCorrelationId(),
      reason: "sanitize_exception",
      ...fields,
    });
    return null;
  }
}

export function renderPreviewHtml(
  rawHtml: string,
  logger: typeof logEvent = logEvent,
): string | null {
  return sanitizePreviewHtml(rawHtml, logger, {});
}

export async function loadPreviewContent(
  db: Queryable,
  { id, version }: { id: string; version?: number },
  logger: typeof logEvent = logEvent,
): Promise<PreviewContent | null> {
  if (typeof id !== "string" || !UUID_RE.test(id)) return null;
  const isSnapshot = version !== undefined;
  if (isSnapshot && (!Number.isInteger(version) || version < 1)) return null;

  if (!isSnapshot) {
    const result = await db.query<DraftRow>(
      "SELECT title, html FROM content_pages WHERE id = $1 LIMIT 1",
      [id],
    );
    const row = result.rows[0];
    if (!row) return null;
    const html = sanitizePreviewHtml(row.html, logger, { id, version: null });
    if (html === null) return null;
    return { title: row.title, html, version: null, isSnapshot: false };
  }

  const result = await db.query<SnapshotRow>(
    `SELECT title, html, version FROM content_page_versions
     WHERE page_id = $1 AND version = $2 LIMIT 1`,
    [id, version],
  );
  const row = result.rows[0];
  if (!row) return null;
  const html = sanitizePreviewHtml(row.html, logger, { id, version: row.version });
  if (html === null) return null;
  return { title: row.title, html, version: row.version, isSnapshot: true };
}
