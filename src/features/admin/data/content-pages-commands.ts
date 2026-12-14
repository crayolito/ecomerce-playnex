import "server-only";
import { BusinessError } from "../../../lib/errors/problem";
import {
  CONTENT_HTML_TOO_LARGE,
  PAGE_SLUG_IMMUTABLE,
  PAGE_SLUG_RESERVED,
  PAGE_SLUG_TAKEN,
} from "../../../lib/errors/codes";
import { isReservedSlug, PAGE_HTML_MAX_BYTES } from "../../../lib/html/constants";
import { sanitizePageHtml } from "../../../lib/html/sanitize";
import { runAdminMutation, type ActionResult, type AdminDeps } from "./admin-mutation";
import {
  auditMeta,
  contentPageStatusLabel,
  insertContentPage,
  isSlugLocked,
  lockPage,
  updateDraftRow,
  type ContentPageEditorDTO,
} from "./content-pages";
import {
  assertHtmlBytesWithinLimit,
  createContentPageSchema,
  saveContentPageDraftSchema,
  type CreateContentPageInput,
  type SaveContentPageDraftInput,
} from "./content-pages-schemas";

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "23505";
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

export function contentPageCommands(deps: AdminDeps) {
  return {
    createPage: (raw: unknown) => createPage(deps, raw),
    saveDraft: (raw: unknown) => saveDraft(deps, raw),
  };
}
