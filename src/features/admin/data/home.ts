import "server-only";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { revalidateHomePublished } from "../../../lib/cache/home-tags";
import { HOME_CONFLICT, HOME_INVALID, HOME_UPLOAD_UNAVAILABLE } from "../../../lib/errors/codes";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { describeError, logEvent } from "../../../lib/log/app-log";
import {
  AdminValidationError,
  runAdminLimitedRead,
  runAdminMutation,
  runAdminRead,
  type ActionResult,
  type AdminDeps,
} from "./admin-mutation";
import {
  readHomeEditorData,
  readHomePromoProductIds,
  type HomeEditorData,
} from "./home-read";
import { readHomeProductSearch, type HomeSearchProduct } from "./home-search";
import {
  publishHomeInputSchema,
  restoreHomeVersionInputSchema,
  saveHomeDraftInputSchema,
  searchHomeProductsInputSchema,
  toggleHomePromoProductInputSchema,
} from "./home-schemas";
import {
  publishHomeTx,
  restoreHomeVersionTx,
  saveHomeDraftTx,
  toggleHomePromoProductTx,
} from "./home-write";

export type { HomeEditorData, HomeEditorVersion } from "./home-read";
export type { HomeSearchProduct } from "./home-search";

const HOME_MUTATION_ERRORS = {
  validation: HOME_INVALID,
  conflict: HOME_CONFLICT,
  unavailable: HOME_UPLOAD_UNAVAILABLE,
} as const;

function revalidatePublishedHome(): void {
  revalidateHomePublished();
  try {
    revalidatePath("/");
  } catch (error) {
    logEvent("error", "home.cache.path_revalidate_error", {
      correlationId: newCorrelationId(),
      message: describeError(error),
    });
  }
}

function validationErrorFromZod(error: z.ZodError): AdminValidationError {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_";
    (fields[key] ??= []).push(issue.code);
  }
  return new AdminValidationError(fields, HOME_INVALID);
}

/** Datos del editor /admin/home (lectura admin, sin audit). */
export function getHomeEditorData(
  deps: AdminDeps,
): Promise<ActionResult<HomeEditorData>> {
  return runAdminRead(deps, "home.editor.read", (db, session) =>
    readHomeEditorData(db, { session }),
  );
}

export function searchHomeProducts(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<HomeSearchProduct[]>> {
  return runAdminLimitedRead(
    deps,
    "home.products.search",
    {
      key: (session) => `admin:home_products_search:${session.userId}`,
      limit: 30,
      windowMs: 60_000,
    },
    async (db) => {
      const parsed = searchHomeProductsInputSchema.safeParse(raw);
      if (!parsed.success) throw validationErrorFromZod(parsed.error);
      return readHomeProductSearch(db, parsed.data);
    },
  );
}

export function saveHomeDraft(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<{ revision: number; savedAt: string }>> {
  return runAdminMutation(deps, raw, {
    action: "home.draft_save",
    entityType: "storefront_page",
    invalidate: null,
    schema: saveHomeDraftInputSchema,
    errorCodes: HOME_MUTATION_ERRORS,
    mutate: (client, input, actor) => saveHomeDraftTx(client, input, actor),
  });
}

export function publishHome(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<{ publishedVersion: number; newDraftVersion: number }>> {
  return runAdminMutation(deps, raw, {
    action: "home.publish",
    entityType: "storefront_page",
    invalidate: null,
    schema: publishHomeInputSchema,
    errorCodes: HOME_MUTATION_ERRORS,
    afterCommit: revalidatePublishedHome,
    mutate: (client, input, actor) => publishHomeTx(client, input, actor),
  });
}

export function getHomePromoProductIds(
  deps: AdminDeps,
): Promise<ActionResult<string[]>> {
  return runAdminRead(deps, "home.promo.read", (db) => readHomePromoProductIds(db));
}

export function toggleHomePromoProduct(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<{ featured: boolean; productIds: string[] }>> {
  return runAdminMutation(deps, raw, {
    action: "home.promo_toggle",
    entityType: "storefront_page",
    invalidate: null,
    schema: toggleHomePromoProductInputSchema,
    errorCodes: HOME_MUTATION_ERRORS,
    afterCommit: revalidatePublishedHome,
    mutate: (client, input, actor) => toggleHomePromoProductTx(client, input, actor),
  });
}

export function restoreHomeVersion(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<{ draftVersion: number; restoredFrom: number }>> {
  return runAdminMutation(deps, raw, {
    action: "home.restore",
    entityType: "storefront_page",
    invalidate: null,
    schema: restoreHomeVersionInputSchema,
    errorCodes: HOME_MUTATION_ERRORS,
    mutate: (client, input, actor) => restoreHomeVersionTx(client, input, actor),
  });
}
