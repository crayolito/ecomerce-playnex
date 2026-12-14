import "server-only";
import { z } from "zod";
import {
  THEME_CONTRAST_FAILED,
  THEME_CONFLICT,
  THEME_INVALID,
} from "../../../lib/errors/codes";
import {
  themeSchema,
  validateThemeDraft,
} from "../../../lib/theme/validation";
import {
  AdminValidationError,
  runAdminMutation,
  runAdminRead,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import {
  listThemeVersions,
  publishTheme,
  readThemeState,
  resetTheme,
  restoreTheme,
  type PublishThemeData,
  type ResetThemeData,
  type RestoreThemeData,
  type ThemeReadState,
  type ThemeVersionRecord,
} from "../data/theme";

/**
 * Casos de uso del tema del sitio (`specs/tema-sitio` §7 / `design` D5/D10).
 *
 * Precheck de dominio antes de Zod: forma/hex/fuente ⇒ THEME_INVALID; forma
 * válida con contraste bajo ⇒ THEME_CONTRAST_FAILED con TODOS los pares. Las
 * claves extra de nivel raíz las deja pasar al strictObject del orquestador
 * para que salgan como VALIDATION_FAILED (allowlist).
 */

const expectedVersionSchema = z.number().int().min(0);

export const publishThemeInputSchema = z.strictObject({
  expectedVersion: expectedVersionSchema,
  theme: themeSchema,
});

export const restoreThemeInputSchema = z.strictObject({
  expectedVersion: expectedVersionSchema,
  version: z.number().int().min(1),
});

export const resetThemeInputSchema = z.strictObject({
  expectedVersion: expectedVersionSchema,
});

export const readThemeInputSchema = z.strictObject({});

export const listThemeVersionsInputSchema = z.strictObject({
  limit: z.number().int().min(1).max(50).default(50),
});

const PUBLISH_ROOT_KEYS: ReadonlySet<string> = new Set([
  "expectedVersion",
  "theme",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function publishThemePrecheck(raw: unknown): void {
  // Campos extra de raíz: que los rechace el strictObject (VALIDATION_FAILED).
  if (
    isRecord(raw) &&
    Object.keys(raw).some((key) => !PUBLISH_ROOT_KEYS.has(key))
  ) {
    return;
  }
  const theme = isRecord(raw) ? raw.theme : undefined;
  const result = validateThemeDraft(theme);
  if (result.ok) return;
  if (result.theme === null) {
    throw new AdminValidationError(result.failures, THEME_INVALID);
  }
  throw new AdminValidationError(result.failures, THEME_CONTRAST_FAILED);
}

function zodFields(error: z.ZodError): Record<string, string[]> {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_";
    (fields[key] ??= []).push(issue.code);
  }
  return fields;
}

function parseInput<S extends z.ZodType>(schema: S, raw: unknown): z.output<S> {
  const parsed = schema.safeParse(raw);
  if (parsed.success) return parsed.data;
  throw new AdminValidationError(zodFields(parsed.error));
}

export type PublishSiteThemeDTO = PublishThemeData;
export type RestoreSiteThemeDTO = RestoreThemeData;
export type ResetSiteThemeDTO = ResetThemeData;
export type ReadSiteThemeDTO = ThemeReadState;
export type ListSiteThemeVersionsDTO = { versions: ThemeVersionRecord[] };

type PublishThemeInput = z.output<typeof publishThemeInputSchema>;
type RestoreThemeInput = z.output<typeof restoreThemeInputSchema>;
type ResetThemeInput = z.output<typeof resetThemeInputSchema>;

export function publishSiteTheme(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<PublishSiteThemeDTO>> {
  return runAdminMutation(deps, raw, {
    action: "site_theme.publish",
    entityType: "site_theme",
    invalidate: null,
    schema: publishThemeInputSchema,
    precheck: publishThemePrecheck,
    errorCodes: { conflict: THEME_CONFLICT },
    mutate: (client, input: PublishThemeInput, actor) =>
      publishTheme(
        client,
        { expectedVersion: input.expectedVersion, theme: input.theme },
        actor.userId,
      ),
  });
}

export function restoreSiteTheme(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<RestoreSiteThemeDTO>> {
  return runAdminMutation(deps, raw, {
    action: "site_theme.restore",
    entityType: "site_theme",
    invalidate: null,
    schema: restoreThemeInputSchema,
    errorCodes: { conflict: THEME_CONFLICT },
    mutate: (client, input: RestoreThemeInput, actor) =>
      restoreTheme(
        client,
        { expectedVersion: input.expectedVersion, version: input.version },
        actor.userId,
      ),
  });
}

export function resetSiteTheme(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<ResetSiteThemeDTO>> {
  return runAdminMutation(deps, raw, {
    action: "site_theme.reset",
    entityType: "site_theme",
    invalidate: null,
    schema: resetThemeInputSchema,
    errorCodes: { conflict: THEME_CONFLICT },
    mutate: (client, input: ResetThemeInput, actor) =>
      resetTheme(client, { expectedVersion: input.expectedVersion }, actor.userId),
  });
}

export function readSiteTheme(
  deps: AdminDeps,
  raw: unknown = {},
): Promise<ActionResult<ReadSiteThemeDTO>> {
  return runAdminRead(deps, "site_theme.read", async (db) => {
    parseInput(readThemeInputSchema, raw);
    return readThemeState(db);
  });
}

export function listSiteThemeVersions(
  deps: AdminDeps,
  raw: unknown = {},
): Promise<ActionResult<ListSiteThemeVersionsDTO>> {
  return runAdminRead(deps, "site_theme.versions.read", async (db) => {
    const input = parseInput(listThemeVersionsInputSchema, raw);
    const versions = await listThemeVersions(db, input.limit);
    return { versions };
  });
}
