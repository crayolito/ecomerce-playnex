"use server";

import { safeInvalidateContentPageCache } from "../../content-pages/data/cache";
import { adminDeps } from "../data/admin-runtime";
import { contentPageCommands } from "../data/content-pages-commands";
import type { ActionResult } from "../data/admin-mutation";
import type {
  ContentPageEditorDTO,
  ContentPageHistoryDTO,
  ContentPageListDTO,
  ContentPageListItemDTO,
} from "../data/content-pages";

/**
 * Server Actions admin de páginas HTML (`paginas-html` U-15).
 * Sin lógica propia: delegan en `contentPageCommands` (authz, rate limit, TX +
 * audit) y solo invalidan caché/rutas cuando el resultado es `ok`.
 */

function invalidateOnOk<T extends { slug: string; id: string }>(
  result: ActionResult<T>,
): ActionResult<T> {
  if (result.ok) {
    safeInvalidateContentPageCache({ slug: result.data.slug, pageId: result.data.id });
  }
  return result;
}

export async function listContentPagesAction(raw: unknown): Promise<ActionResult<ContentPageListDTO>> {
  return contentPageCommands(adminDeps()).listPages(raw);
}

export async function readContentPageAction(raw: unknown): Promise<ActionResult<ContentPageEditorDTO>> {
  return contentPageCommands(adminDeps()).readPage(raw);
}

export async function readContentPageHistoryAction(raw: unknown): Promise<ActionResult<ContentPageHistoryDTO>> {
  return contentPageCommands(adminDeps()).readPageHistory(raw);
}

export async function createContentPageAction(raw: unknown): Promise<ActionResult<ContentPageEditorDTO>> {
  return invalidateOnOk(await contentPageCommands(adminDeps()).createPage(raw));
}

export async function saveContentPageDraftAction(raw: unknown): Promise<ActionResult<ContentPageEditorDTO>> {
  return invalidateOnOk(await contentPageCommands(adminDeps()).saveDraft(raw));
}

export async function publishContentPageAction(
  raw: unknown,
): Promise<ActionResult<ContentPageListItemDTO & { noop: boolean }>> {
  return invalidateOnOk(await contentPageCommands(adminDeps()).publish(raw));
}

export async function unpublishContentPageAction(
  raw: unknown,
): Promise<ActionResult<ContentPageListItemDTO>> {
  return invalidateOnOk(await contentPageCommands(adminDeps()).unpublish(raw));
}

export async function restoreContentPageVersionAction(
  raw: unknown,
): Promise<ActionResult<ContentPageListItemDTO & { restoredFromVersion: number }>> {
  return invalidateOnOk(await contentPageCommands(adminDeps()).restore(raw));
}
