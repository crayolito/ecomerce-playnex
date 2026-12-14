"use server";

import { revalidateTag } from "next/cache";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { describeError, logEvent } from "../../../lib/log/app-log";
import { SITE_THEME_TAG } from "../../../lib/theme/cache-tag";
import {
  listSiteThemeVersions,
  publishSiteTheme,
  readSiteTheme,
  resetSiteTheme,
  restoreSiteTheme,
  type ListSiteThemeVersionsDTO,
  type PublishSiteThemeDTO,
  type ReadSiteThemeDTO,
  type ResetSiteThemeDTO,
  type RestoreSiteThemeDTO,
} from "../application/theme";
import type { ActionResult } from "../data/admin-mutation";
import { adminDeps } from "../data/admin-runtime";

/**
 * Server Actions del tema del sitio (`specs/tema-sitio` D10).
 *
 * Sin lógica propia: delegan en la capa de aplicación (authz/rate limit/TX +
 * audit). Tras `ok` de cada mutación invalidan el tag único del tema fuera de
 * la TX; si `revalidateTag` falla, se loguea y el `ok` ya commiteado se
 * conserva (el estado persistido es correcto).
 */

export async function publishSiteThemeAction(
  raw: unknown,
): Promise<ActionResult<PublishSiteThemeDTO>> {
  const result = await publishSiteTheme(adminDeps(), raw);
  if (result.ok) {
    try {
      revalidateTag(SITE_THEME_TAG, { expire: 0 });
    } catch (error) {
      logEvent("error", "site_theme.revalidate.failed", {
        correlationId: newCorrelationId(),
        message: describeError(error),
      });
    }
  }
  return result;
}

export async function restoreSiteThemeAction(
  raw: unknown,
): Promise<ActionResult<RestoreSiteThemeDTO>> {
  const result = await restoreSiteTheme(adminDeps(), raw);
  if (result.ok) {
    try {
      revalidateTag(SITE_THEME_TAG, { expire: 0 });
    } catch (error) {
      logEvent("error", "site_theme.revalidate.failed", {
        correlationId: newCorrelationId(),
        message: describeError(error),
      });
    }
  }
  return result;
}

export async function resetSiteThemeAction(
  raw: unknown,
): Promise<ActionResult<ResetSiteThemeDTO>> {
  const result = await resetSiteTheme(adminDeps(), raw);
  if (result.ok) {
    try {
      revalidateTag(SITE_THEME_TAG, { expire: 0 });
    } catch (error) {
      logEvent("error", "site_theme.revalidate.failed", {
        correlationId: newCorrelationId(),
        message: describeError(error),
      });
    }
  }
  return result;
}

export async function readSiteThemeAction(
  raw: unknown = {},
): Promise<ActionResult<ReadSiteThemeDTO>> {
  return readSiteTheme(adminDeps(), raw);
}

export async function listSiteThemeVersionsAction(
  raw: unknown = {},
): Promise<ActionResult<ListSiteThemeVersionsDTO>> {
  return listSiteThemeVersions(adminDeps(), raw);
}
