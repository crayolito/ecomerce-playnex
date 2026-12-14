import { z } from "zod";
import {
  PAGE_HTML_MAX_BYTES,
  PAGE_SLUG_MAX_LENGTH,
  PAGE_TITLE_MAX_LENGTH,
  SLUG_RE,
} from "../../../lib/html/constants";
import { CONTENT_HTML_TOO_LARGE } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";

/**
 * Schemas de las actions admin de páginas HTML (`paginas-html` §2.9).
 * Todos `strictObject`: cualquier campo extra (status, version, publishedVersionId,
 * createdBy, updatedBy, description…) se rechaza antes de tocar la DB.
 */

const titleSchema = z.string().trim().min(1).max(PAGE_TITLE_MAX_LENGTH);
const slugSchema = z.string().max(PAGE_SLUG_MAX_LENGTH).regex(SLUG_RE);
const versionSchema = z.number().int().min(1);

export const listContentPagesSchema = z.strictObject({
  page: z.number().int().min(1).max(500).default(1),
});

export const readContentPageSchema = z.strictObject({
  id: z.uuid(),
});

export const readContentPageHistorySchema = z.strictObject({
  id: z.uuid(),
  page: z.number().int().min(1).max(500).default(1),
});

export const createContentPageSchema = z.strictObject({
  title: titleSchema,
  slug: slugSchema,
});

export const saveContentPageDraftSchema = z.strictObject({
  id: z.uuid(),
  title: titleSchema,
  slug: slugSchema.optional(),
  html: z.string(),
  expectedVersion: versionSchema,
});

export const publishContentPageSchema = z.strictObject({
  id: z.uuid(),
  expectedVersion: versionSchema,
  restoredFromVersion: versionSchema.optional(),
});

export const unpublishContentPageSchema = z.strictObject({
  id: z.uuid(),
  expectedVersion: versionSchema,
});

export const restoreContentPageVersionSchema = z.strictObject({
  id: z.uuid(),
  version: versionSchema,
  expectedVersion: versionSchema,
});

export const signContentImageUploadSchema = z.strictObject({
  pageId: z.uuid().optional(),
});

export type ListContentPagesInput = z.output<typeof listContentPagesSchema>;
export type CreateContentPageInput = z.output<typeof createContentPageSchema>;
export type SaveContentPageDraftInput = z.output<typeof saveContentPageDraftSchema>;
export type PublishContentPageInput = z.output<typeof publishContentPageSchema>;
export type UnpublishContentPageInput = z.output<typeof unpublishContentPageSchema>;
export type RestoreContentPageVersionInput = z.output<typeof restoreContentPageVersionSchema>;
export type SignContentImageUploadInput = z.output<typeof signContentImageUploadSchema>;

/**
 * Precheck barato de bytes UTF-8 sobre el input crudo, antes de Zod y de abrir
 * transacción. No parsea HTML ni hidrata: solo mide el string del campo.
 */
export function assertHtmlBytesWithinLimit(
  raw: unknown,
  field: string,
  maxBytes: number = PAGE_HTML_MAX_BYTES,
): void {
  if (typeof raw !== "object" || raw === null) return;
  const value = (raw as Record<string, unknown>)[field];
  if (typeof value === "string" && Buffer.byteLength(value, "utf8") > maxBytes) {
    throw new BusinessError(CONTENT_HTML_TOO_LARGE);
  }
}
