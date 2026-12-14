import "server-only";
import { signCloudinaryUpload } from "../../../lib/cloudinary/sign-upload";
import { toActionError } from "../../../lib/errors/action-error";
import {
  CATALOG_UNAVAILABLE,
  CONTENT_HTML_TOO_LARGE,
  IMAGE_UPLOAD_NOT_CONFIGURED,
  PAGE_CONFLICT,
  PAGE_NOT_FOUND,
  PAGE_NOT_PUBLISHED,
  PAGE_SLUG_IMMUTABLE,
  PAGE_SLUG_RESERVED,
  PAGE_SLUG_TAKEN,
  RATE_LIMITED,
  UNAUTHENTICATED,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { isReservedSlug, PAGE_HTML_MAX_BYTES, CLOUDINARY_IMAGE_MAX_BYTES } from "../../../lib/html/constants";
import { sanitizePageHtml } from "../../../lib/html/sanitize";
import { consoleSecuritySink } from "../../../lib/log/security-event";
import { checkRateLimit } from "../../../lib/rate-limit/memory-rate-limit";
import {
  ADMIN_MUTATION_LIMIT,
  ADMIN_MUTATION_WINDOW_MS,
  AdminValidationError,
  runAdminMutation,
  runAdminRead,
  sanitizeIp,
  type ActionResult,
  type AdminDeps,
} from "./admin-mutation";
import {
  auditMeta,
  contentPageStatusLabel,
  getSnapshot,
  insertContentPage,
  insertSnapshot,
  isSlugLocked,
  listContentPages,
  lockPage,
  markPublished,
  markUnpublished,
  readContentPage,
  readContentPageHistory,
  updateDraftRow,
  updateFromSnapshotRow,
  type ContentPageEditorDTO,
  type ContentPageHistoryDTO,
  type ContentPageListDTO,
  type ContentPageListItemDTO,
  type LockedContentPage,
} from "./content-pages";
import {
  assertHtmlBytesWithinLimit,
  createContentPageSchema,
  publishContentPageSchema,
  readContentPageHistorySchema,
  readContentPageSchema,
  listContentPagesSchema,
  restoreContentPageVersionSchema,
  saveContentPageDraftSchema,
  signContentImageUploadSchema,
  unpublishContentPageSchema,
  type CreateContentPageInput,
  type PublishContentPageInput,
  type RestoreContentPageVersionInput,
  type SaveContentPageDraftInput,
  type SignContentImageUploadInput,
  type UnpublishContentPageInput,
} from "./content-pages-schemas";

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "23505";
}

type PublishResult = ContentPageListItemDTO & { noop: boolean };
type RestoreResult = ContentPageListItemDTO & { restoredFromVersion: number };

function toListItem(page: {
  id: string;
  slug: string;
  title: string;
  status: "draft" | "published";
  version: number;
  publishedVersion: number | null;
  updatedAt: string;
  createdAt: string;
}): ContentPageListItemDTO {
  return {
    id: page.id,
    slug: page.slug,
    title: page.title,
    status: page.status,
    version: page.version,
    publishedVersion: page.publishedVersion,
    statusLabel: contentPageStatusLabel(page.status, page.version, page.publishedVersion),
    updatedAt: page.updatedAt,
    createdAt: page.createdAt,
  };
}

function lockedListItem(
  locked: LockedContentPage,
  version: number,
  status: "draft" | "published",
  publishedVersion: number | null,
  updatedAt: Date,
): ContentPageListItemDTO {
  return {
    id: locked.id,
    slug: locked.slug,
    title: locked.title,
    status,
    version,
    publishedVersion,
    statusLabel: contentPageStatusLabel(status, version, publishedVersion),
    updatedAt: updatedAt.toISOString(),
    createdAt: locked.createdAt.toISOString(),
  };
}

async function createPage(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<ContentPageEditorDTO>> {
  return runAdminMutation(deps, raw, {
    action: "content.page.create",
    entityType: "content_page",
    invalidate: null,
    schema: createContentPageSchema,
    mutate: async (client, input: CreateContentPageInput, actor) => {
      if (isReservedSlug(input.slug)) throw new BusinessError(PAGE_SLUG_RESERVED);
      let created: Awaited<ReturnType<typeof insertContentPage>>;
      try {
        created = await insertContentPage(client, {
          title: input.title,
          slug: input.slug,
          actorId: actor.userId,
        });
      } catch (error) {
        if (isUniqueViolation(error)) throw new BusinessError(PAGE_SLUG_TAKEN);
        throw error;
      }
      const data: ContentPageEditorDTO = {
        ...created,
        html: "",
        bytes: 0,
        slugLocked: false,
        publishedAt: null,
      };
      return { entityId: created.id, before: null, after: auditMeta(created, ""), data };
    },
  });
}

async function saveDraft(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<ContentPageEditorDTO>> {
  return runAdminMutation(deps, raw, {
    action: "content.page.save_draft",
    entityType: "content_page",
    invalidate: null,
    schema: saveContentPageDraftSchema,
    precheck: (input) => assertHtmlBytesWithinLimit(input, "html", PAGE_HTML_MAX_BYTES),
    mutate: async (client, input: SaveContentPageDraftInput, actor) => {
      const locked = await lockPage(client, input.id, input.expectedVersion);
      const slugLocked = await isSlugLocked(client, locked);
      const nextSlug = input.slug ?? locked.slug;
      if (nextSlug !== locked.slug) {
        if (isReservedSlug(nextSlug)) throw new BusinessError(PAGE_SLUG_RESERVED);
        if (slugLocked) throw new BusinessError(PAGE_SLUG_IMMUTABLE);
      }
      const clean = sanitizePageHtml(input.html);
      if (!clean.ok) throw new BusinessError(CONTENT_HTML_TOO_LARGE);
      let updated: Awaited<ReturnType<typeof updateDraftRow>>;
      try {
        updated = await updateDraftRow(client, {
          id: locked.id,
          title: input.title,
          slug: nextSlug,
          html: clean.html,
          expectedVersion: input.expectedVersion,
          actorId: actor.userId,
        });
      } catch (error) {
        if (isUniqueViolation(error)) throw new BusinessError(PAGE_SLUG_TAKEN);
        throw error;
      }
      const data: ContentPageEditorDTO = {
        id: locked.id,
        slug: nextSlug,
        title: input.title,
        status: locked.status,
        version: updated.version,
        publishedVersion: locked.publishedVersion,
        statusLabel: contentPageStatusLabel(locked.status, updated.version, locked.publishedVersion),
        updatedAt: updated.updatedAt.toISOString(),
        createdAt: locked.createdAt.toISOString(),
        html: clean.html,
        bytes: clean.bytes,
        slugLocked,
        publishedAt: locked.publishedAt ? locked.publishedAt.toISOString() : null,
      };
      return {
        entityId: locked.id,
        before: auditMeta(locked, locked.html),
        after: auditMeta(
          {
            slug: nextSlug,
            title: input.title,
            status: locked.status,
            version: updated.version,
            publishedVersion: locked.publishedVersion,
          },
          clean.html,
        ),
        data,
      };
    },
  });
}

function publishFailure(error: unknown): ActionResult<never> {
  if (error instanceof BusinessError) return toActionError(error);
  const unavailable = new BusinessError(CATALOG_UNAVAILABLE);
  console.error("admin content publish failed", { correlationId: unavailable.correlationId, error });
  return toActionError(unavailable);
}

/** Consume 1 token del mismo bucket que `runAdminMutation` (la rama no-op no lo toca). */
async function consumeNoopRateLimit(deps: AdminDeps, action: string, userId: string): Promise<void> {
  const result = checkRateLimit({
    key: `admin:mutation:${userId}`,
    limit: ADMIN_MUTATION_LIMIT,
    windowMs: ADMIN_MUTATION_WINDOW_MS,
    clock: deps.clock,
  });
  if (result.allowed) return;
  const ip = sanitizeIp(await deps.getIp());
  (deps.securitySink ?? consoleSecuritySink)({
    event: "rate_limited",
    action,
    userId,
    ip,
    at: (deps.clock?.now() ?? new Date()).toISOString(),
  });
  const error = new BusinessError(RATE_LIMITED);
  throw Object.assign(error, { retryAfterSec: result.retryAfterSec });
}

async function publish(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<PublishResult>> {
  const action = "content.page.publish";
  const pre = await runAdminRead(deps, action, async (db) => {
    const parsed = publishContentPageSchema.safeParse(raw);
    if (!parsed.success) return null;
    const page = await readContentPage(db, { id: parsed.data.id });
    if (!page) throw new BusinessError(PAGE_NOT_FOUND);
    if (page.status === "published" && page.publishedVersion === page.version) {
      return { page, input: parsed.data };
    }
    return null;
  });
  if (!pre.ok) return pre;
  if (pre.data) {
    const session = await deps.getSession();
    try {
      if (!session) throw new BusinessError(UNAUTHENTICATED);
      await consumeNoopRateLimit(deps, action, session.userId);
    } catch (error) {
      if (error instanceof BusinessError) {
        const retryAfterSec = (error as { retryAfterSec?: number }).retryAfterSec;
        return toActionError(
          retryAfterSec !== undefined
            ? { code: error.code, correlationId: error.correlationId, retryAfterSec }
            : error,
        );
      }
      return publishFailure(error);
    }
    return { ok: true, data: { ...toListItem(pre.data.page), noop: true } };
  }

  return runAdminMutation(deps, raw, {
    action,
    entityType: "content_page",
    invalidate: null,
    schema: publishContentPageSchema,
    mutate: async (client, input: PublishContentPageInput, actor) => {
      const locked = await lockPage(client, input.id, input.expectedVersion);
      if (locked.status === "published" && locked.publishedVersion === locked.version) {
        throw new BusinessError(PAGE_CONFLICT);
      }
      if (locked.title.trim().length === 0) {
        throw new AdminValidationError({ title: ["too_small"] });
      }
      const clean = sanitizePageHtml(locked.html);
      if (!clean.ok) throw new BusinessError(CONTENT_HTML_TOO_LARGE);
      if (clean.html.trim().length === 0) {
        throw new AdminValidationError({ html: ["too_small"] });
      }
      let restoredFromVersion: number | null = null;
      if (input.restoredFromVersion !== undefined) {
        const snapshot = await getSnapshot(client, locked.id, input.restoredFromVersion);
        if (!snapshot) throw new AdminValidationError({ restoredFromVersion: ["not_found"] });
        restoredFromVersion = input.restoredFromVersion;
      }
      const title = locked.title.trim();
      let snapshot: Awaited<ReturnType<typeof insertSnapshot>>;
      try {
        snapshot = await insertSnapshot(client, {
          pageId: locked.id,
          version: locked.version,
          title,
          html: clean.html,
          restoredFromVersion,
          actorId: actor.userId,
        });
      } catch (error) {
        if (isUniqueViolation(error)) throw new BusinessError(PAGE_CONFLICT);
        throw error;
      }
      const published = await markPublished(client, {
        id: locked.id,
        expectedVersion: input.expectedVersion,
        snapshotId: snapshot.id,
        actorId: actor.userId,
      });
      const data: PublishResult = {
        ...lockedListItem(locked, locked.version, "published", locked.version, published.updatedAt),
        title,
        noop: false,
      };
      return {
        entityId: locked.id,
        before: auditMeta(locked, locked.html),
        after: auditMeta(
          {
            slug: locked.slug,
            title,
            status: "published",
            version: locked.version,
            publishedVersion: locked.version,
          },
          clean.html,
        ),
        data,
      };
    },
  });
}

async function unpublish(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<ContentPageListItemDTO>> {
  return runAdminMutation(deps, raw, {
    action: "content.page.unpublish",
    entityType: "content_page",
    invalidate: null,
    schema: unpublishContentPageSchema,
    mutate: async (client, input: UnpublishContentPageInput, actor) => {
      const locked = await lockPage(client, input.id, input.expectedVersion);
      if (locked.status !== "published") throw new BusinessError(PAGE_NOT_PUBLISHED);
      const updated = await markUnpublished(client, {
        id: locked.id,
        expectedVersion: input.expectedVersion,
        actorId: actor.userId,
      });
      const data = lockedListItem(locked, updated.version, "draft", null, updated.updatedAt);
      return {
        entityId: locked.id,
        before: auditMeta(locked, locked.html),
        after: auditMeta(
          {
            slug: locked.slug,
            title: locked.title,
            status: "draft",
            version: updated.version,
            publishedVersion: null,
          },
          locked.html,
        ),
        data,
      };
    },
  });
}

async function restore(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<RestoreResult>> {
  return runAdminMutation(deps, raw, {
    action: "content.page.restore",
    entityType: "content_page",
    invalidate: null,
    schema: restoreContentPageVersionSchema,
    mutate: async (client, input: RestoreContentPageVersionInput, actor) => {
      const locked = await lockPage(client, input.id, input.expectedVersion);
      const snapshot = await getSnapshot(client, locked.id, input.version);
      if (!snapshot) throw new BusinessError(PAGE_NOT_FOUND);
      const clean = sanitizePageHtml(snapshot.html);
      if (!clean.ok || clean.html.trim().length === 0) {
        throw new AdminValidationError({ html: ["too_small"] });
      }
      const updated = await updateFromSnapshotRow(client, {
        id: locked.id,
        title: snapshot.title,
        html: clean.html,
        expectedVersion: input.expectedVersion,
        actorId: actor.userId,
      });
      const data: RestoreResult = {
        ...lockedListItem(
          locked,
          updated.version,
          locked.status,
          locked.publishedVersion,
          updated.updatedAt,
        ),
        title: snapshot.title,
        restoredFromVersion: snapshot.version,
      };
      return {
        entityId: locked.id,
        before: auditMeta(locked, locked.html),
        after: auditMeta(
          {
            slug: locked.slug,
            title: snapshot.title,
            status: locked.status,
            version: updated.version,
            publishedVersion: locked.publishedVersion,
          },
          clean.html,
        ),
        data,
      };
    },
  });
}

async function listPages(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<ContentPageListDTO>> {
  return runAdminRead(deps, "content.page.list", async (db) => {
    const parsed = listContentPagesSchema.safeParse(raw);
    if (!parsed.success) throw new AdminValidationError({ page: ["invalid"] });
    return listContentPages(db, { page: parsed.data.page });
  });
}

async function readPage(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<ContentPageEditorDTO>> {
  return runAdminRead(deps, "content.page.read", async (db) => {
    const parsed = readContentPageSchema.safeParse(raw);
    if (!parsed.success) throw new AdminValidationError({ id: ["invalid"] });
    const page = await readContentPage(db, { id: parsed.data.id });
    if (!page) throw new BusinessError(PAGE_NOT_FOUND);
    return page;
  });
}

async function readPageHistory(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<ContentPageHistoryDTO>> {
  return runAdminRead(deps, "content.page.history", async (db) => {
    const parsed = readContentPageHistorySchema.safeParse(raw);
    if (!parsed.success) throw new AdminValidationError({ page: ["invalid"] });
    return readContentPageHistory(db, { id: parsed.data.id, page: parsed.data.page });
  });
}

export async function signContentImageUpload(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<Awaited<NonNullable<ReturnType<typeof signCloudinaryUpload>>>>> {
  return runAdminMutation(deps, raw, {
    action: "content.image.sign",
    entityType: "content_image",
    invalidate: null,
    schema: signContentImageUploadSchema,
    mutate: async (client, input: SignContentImageUploadInput) => {
      if (input.pageId) {
        const exists = await client.query(`SELECT 1 FROM content_pages WHERE id = $1`, [input.pageId]);
        if ((exists.rowCount ?? 0) === 0) throw new BusinessError(PAGE_NOT_FOUND);
      }
      const signed = signCloudinaryUpload({
        folderSuffix: "content",
        allowedFormats: "jpg,jpeg,png,webp,avif",
        maxFileSize: CLOUDINARY_IMAGE_MAX_BYTES,
      });
      if (!signed) throw new BusinessError(IMAGE_UPLOAD_NOT_CONFIGURED);
      return {
        entityId: input.pageId ?? null,
        before: null,
        after: {
          cloudName: signed.cloudName,
          folder: signed.folder,
          allowedFormats: signed.allowedFormats,
          maxFileSize: signed.maxFileSize,
          timestamp: signed.timestamp,
          pageId: input.pageId ?? null,
        },
        data: signed,
      };
    },
  });
}

export function contentPageCommands(deps: AdminDeps) {
  return {
    createPage: (raw: unknown) => createPage(deps, raw),
    saveDraft: (raw: unknown) => saveDraft(deps, raw),
    publish: (raw: unknown) => publish(deps, raw),
    unpublish: (raw: unknown) => unpublish(deps, raw),
    restore: (raw: unknown) => restore(deps, raw),
    listPages: (raw: unknown) => listPages(deps, raw),
    readPage: (raw: unknown) => readPage(deps, raw),
    readPageHistory: (raw: unknown) => readPageHistory(deps, raw),
  };
}
