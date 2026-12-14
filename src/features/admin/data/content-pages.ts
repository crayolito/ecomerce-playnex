import "server-only";
import { createHash } from "node:crypto";
import type { Queryable } from "../../../lib/db/queryable";
import { PAGE_CONFLICT, PAGE_NOT_FOUND } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";

/**
 * Persistencia y DTOs de páginas HTML admin (`paginas-html` §2.2/§2.9).
 * Las funciones de escritura asumen la TX abierta por `runAdminMutation` (sin
 * `BEGIN`/`COMMIT` acá). Concurrencia: `SELECT … FOR UPDATE` + `expectedVersion`.
 */

import type {
  ContentPageEditorDTO,
  ContentPageHistoryDTO,
  ContentPageHistoryItemDTO,
  ContentPageListItemDTO,
  ContentPageListDTO,
  ContentPageStatus,
  ContentPageStatusLabel,
} from "../lib/content-page-types";

export const CONTENT_PAGE_SIZE = 20;
export type {
  ContentPageEditorDTO,
  ContentPageHistoryDTO,
  ContentPageHistoryItemDTO,
  ContentPageListItemDTO,
  ContentPageListDTO,
  ContentPageStatus,
  ContentPageStatusLabel,
} from "../lib/content-page-types";
export type LockedContentPage = {
  id: string;
  slug: string;
  title: string;
  html: string;
  status: ContentPageStatus;
  version: number;
  publishedVersionId: string | null;
  publishedVersion: number | null;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type ContentPageSnapshot = {
  id: string;
  pageId: string;
  version: number;
  title: string;
  html: string;
  restoredFromVersion: number | null;
  createdAt: Date;
};

export type AuditMetaSource = {
  slug: string;
  title: string;
  status: ContentPageStatus;
  version: number;
  publishedVersion: number | null;
};

export type AuditPageMeta = AuditMetaSource & { htmlSha256: string; htmlBytes: number };

export function contentPageStatusLabel(
  status: ContentPageStatus,
  version: number,
  publishedVersion: number | null,
): ContentPageStatusLabel {
  if (status === "draft") return "Borrador";
  return publishedVersion === version ? "Publicada" : "Cambios sin publicar";
}

function iso(value: Date | string): string {
  return (value instanceof Date ? value : new Date(value)).toISOString();
}

type ListRow = {
  id: string;
  slug: string;
  title: string;
  status: ContentPageStatus;
  version: number;
  published_version: number | null;
  created_at: Date;
  updated_at: Date;
};

function mapItem(row: ListRow): ContentPageListItemDTO {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    status: row.status,
    version: row.version,
    publishedVersion: row.published_version,
    statusLabel: contentPageStatusLabel(row.status, row.version, row.published_version),
    updatedAt: iso(row.updated_at),
    createdAt: iso(row.created_at),
  };
}

const LIST_SELECT = `
  SELECT c.id, c.slug, c.title, c.status, c.version,
         v.version AS published_version, c.created_at, c.updated_at
    FROM content_pages c
    LEFT JOIN content_page_versions v ON v.id = c.published_version_id`;

export async function listContentPages(
  db: Queryable,
  { page }: { page: number },
): Promise<ContentPageListDTO> {
  const count = await db.query<{ total: number }>(
    `SELECT COUNT(*)::int AS total FROM content_pages`,
  );
  const rows = await db.query<ListRow>(
    `${LIST_SELECT}
     ORDER BY c.updated_at DESC, c.id DESC
     LIMIT $1 OFFSET $2`,
    [CONTENT_PAGE_SIZE, (page - 1) * CONTENT_PAGE_SIZE],
  );
  return {
    items: rows.rows.map(mapItem),
    total: count.rows[0]?.total ?? 0,
    page,
    pageSize: CONTENT_PAGE_SIZE,
  };
}

type EditorRow = ListRow & {
  html: string;
  bytes: number;
  has_snapshot: boolean;
  published_at: Date | null;
};

export async function readContentPage(
  db: Queryable,
  { id }: { id: string },
): Promise<ContentPageEditorDTO | null> {
  const result = await db.query<EditorRow>(
    `SELECT c.id, c.slug, c.title, c.html, c.status, c.version,
            octet_length(c.html)::int AS bytes,
            EXISTS (SELECT 1 FROM content_page_versions cv WHERE cv.page_id = c.id) AS has_snapshot,
            v.version AS published_version, v.created_at AS published_at,
            c.created_at, c.updated_at
       FROM content_pages c
       LEFT JOIN content_page_versions v ON v.id = c.published_version_id
      WHERE c.id = $1`,
    [id],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    ...mapItem(row),
    html: row.html,
    bytes: row.bytes,
    slugLocked: row.status === "published" || row.has_snapshot,
    publishedAt: row.published_at ? iso(row.published_at) : null,
  };
}

type HistoryRow = {
  id: string;
  version: number;
  title: string;
  bytes: number;
  restored_from_version: number | null;
  created_at: Date;
};

export async function readContentPageHistory(
  db: Queryable,
  { id, page }: { id: string; page: number },
): Promise<ContentPageHistoryDTO> {
  const count = await db.query<{ total: number }>(
    `SELECT COUNT(*)::int AS total FROM content_page_versions WHERE page_id = $1`,
    [id],
  );
  const rows = await db.query<HistoryRow>(
    `SELECT id, version, title, octet_length(html)::int AS bytes,
            restored_from_version, created_at
       FROM content_page_versions
      WHERE page_id = $1
      ORDER BY version DESC, created_at DESC
      LIMIT $2 OFFSET $3`,
    [id, CONTENT_PAGE_SIZE, (page - 1) * CONTENT_PAGE_SIZE],
  );
  return {
    items: rows.rows.map((row) => ({
      id: row.id,
      version: row.version,
      title: row.title,
      bytes: row.bytes,
      restoredFromVersion: row.restored_from_version,
      createdAt: iso(row.created_at),
    })),
    total: count.rows[0]?.total ?? 0,
    page,
    pageSize: CONTENT_PAGE_SIZE,
  };
}

type LockedRow = {
  id: string;
  slug: string;
  title: string;
  html: string;
  status: ContentPageStatus;
  version: number;
  published_version_id: string | null;
  published_version: number | null;
  published_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

/** Lockea el borrador en la TX actual y compara `expectedVersion`. */
export async function lockPage(
  db: Queryable,
  id: string,
  expectedVersion: number,
): Promise<LockedContentPage> {
  const result = await db.query<LockedRow>(
    `SELECT c.id, c.slug, c.title, c.html, c.status, c.version,
            c.published_version_id, v.version AS published_version,
            v.created_at AS published_at, c.created_at, c.updated_at
       FROM content_pages c
       LEFT JOIN content_page_versions v ON v.id = c.published_version_id
      WHERE c.id = $1
      FOR UPDATE OF c`,
    [id],
  );
  const row = result.rows[0];
  if (!row) throw new BusinessError(PAGE_NOT_FOUND);
  if (row.version !== expectedVersion) throw new BusinessError(PAGE_CONFLICT);
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    html: row.html,
    status: row.status,
    version: row.version,
    publishedVersionId: row.published_version_id,
    publishedVersion: row.published_version,
    publishedAt: row.published_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

type SnapshotRow = {
  id: string;
  page_id: string;
  version: number;
  title: string;
  html: string;
  restored_from_version: number | null;
  created_at: Date;
};

export async function getSnapshot(
  db: Queryable,
  pageId: string,
  version: number,
): Promise<ContentPageSnapshot | null> {
  const result = await db.query<SnapshotRow>(
    `SELECT id, page_id, version, title, html, restored_from_version, created_at
       FROM content_page_versions
      WHERE page_id = $1 AND version = $2`,
    [pageId, version],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    pageId: row.page_id,
    version: row.version,
    title: row.title,
    html: row.html,
    restoredFromVersion: row.restored_from_version,
    createdAt: row.created_at,
  };
}

/** El slug queda inmutable si la página está publicada o ya tiene historial. */
export async function isSlugLocked(
  db: Queryable,
  page: { id: string; status: ContentPageStatus },
): Promise<boolean> {
  if (page.status === "published") return true;
  const result = await db.query(
    `SELECT 1 FROM content_page_versions WHERE page_id = $1 LIMIT 1`,
    [page.id],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function insertContentPage(
  db: Queryable,
  input: { title: string; slug: string; actorId: string },
): Promise<ContentPageListItemDTO> {
  const result = await db.query<ListRow>(
    `INSERT INTO content_pages (slug, title, html, status, version, published_version_id, created_by, updated_by)
     VALUES ($1, $2, '', 'draft', 1, NULL, $3, $3)
     RETURNING id, slug, title, status, version, NULL::int AS published_version, created_at, updated_at`,
    [input.slug, input.title, input.actorId],
  );
  return mapItem(result.rows[0]!);
}

export async function updateDraftRow(
  db: Queryable,
  input: {
    id: string;
    title: string;
    slug: string;
    html: string;
    expectedVersion: number;
    actorId: string;
  },
): Promise<{ version: number; updatedAt: Date }> {
  const result = await db.query<{ version: number; updated_at: Date }>(
    `UPDATE content_pages
        SET title = $2, slug = $3, html = $4, version = version + 1, updated_by = $5
      WHERE id = $1 AND version = $6
      RETURNING version, updated_at`,
    [input.id, input.title, input.slug, input.html, input.actorId, input.expectedVersion],
  );
  const row = result.rows[0];
  if (!row) throw new BusinessError(PAGE_CONFLICT);
  return { version: row.version, updatedAt: row.updated_at };
}

export async function insertSnapshot(
  db: Queryable,
  input: {
    pageId: string;
    version: number;
    title: string;
    html: string;
    restoredFromVersion: number | null;
    actorId: string;
  },
): Promise<ContentPageSnapshot> {
  const result = await db.query<SnapshotRow>(
    `INSERT INTO content_page_versions (page_id, version, title, html, restored_from_version, created_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, page_id, version, title, html, restored_from_version, created_at`,
    [input.pageId, input.version, input.title, input.html, input.restoredFromVersion, input.actorId],
  );
  const row = result.rows[0]!;
  return {
    id: row.id,
    pageId: row.page_id,
    version: row.version,
    title: row.title,
    html: row.html,
    restoredFromVersion: row.restored_from_version,
    createdAt: row.created_at,
  };
}

export async function markPublished(
  db: Queryable,
  input: { id: string; expectedVersion: number; snapshotId: string; actorId: string },
): Promise<{ updatedAt: Date }> {
  const result = await db.query<{ updated_at: Date }>(
    `UPDATE content_pages
        SET status = 'published', published_version_id = $2, updated_by = $4
      WHERE id = $1 AND version = $3
      RETURNING updated_at`,
    [input.id, input.snapshotId, input.expectedVersion, input.actorId],
  );
  const row = result.rows[0];
  if (!row) throw new BusinessError(PAGE_CONFLICT);
  return { updatedAt: row.updated_at };
}

export async function markUnpublished(
  db: Queryable,
  input: { id: string; expectedVersion: number; actorId: string },
): Promise<{ version: number; updatedAt: Date }> {
  const result = await db.query<{ version: number; updated_at: Date }>(
    `UPDATE content_pages
        SET status = 'draft', published_version_id = NULL, version = version + 1, updated_by = $3
      WHERE id = $1 AND version = $2
      RETURNING version, updated_at`,
    [input.id, input.expectedVersion, input.actorId],
  );
  const row = result.rows[0];
  if (!row) throw new BusinessError(PAGE_CONFLICT);
  return { version: row.version, updatedAt: row.updated_at };
}

export async function updateFromSnapshotRow(
  db: Queryable,
  input: { id: string; title: string; html: string; expectedVersion: number; actorId: string },
): Promise<{ version: number; updatedAt: Date }> {
  const result = await db.query<{ version: number; updated_at: Date }>(
    `UPDATE content_pages
        SET title = $2, html = $3, version = version + 1, updated_by = $4
      WHERE id = $1 AND version = $5
      RETURNING version, updated_at`,
    [input.id, input.title, input.html, input.actorId, input.expectedVersion],
  );
  const row = result.rows[0];
  if (!row) throw new BusinessError(PAGE_CONFLICT);
  return { version: row.version, updatedAt: row.updated_at };
}

/** Metadata de auditoría acotada: hash y bytes, nunca el HTML. */
export function auditMeta(row: AuditMetaSource, html: string): AuditPageMeta {
  return {
    slug: row.slug,
    title: row.title,
    status: row.status,
    version: row.version,
    publishedVersion: row.publishedVersion,
    htmlSha256: createHash("sha256").update(html, "utf8").digest("hex"),
    htmlBytes: Buffer.byteLength(html, "utf8"),
  };
}
