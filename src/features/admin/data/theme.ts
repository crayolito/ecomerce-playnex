import "server-only";
import type { PoolClient } from "pg";
import type { Queryable } from "../../../lib/db/queryable";
import {
  THEME_CONFLICT,
  THEME_INVALID,
  THEME_VERSION_NOT_FOUND,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import {
  THEME_COLOR_KEYS,
  THEME_DEFAULTS,
  type FontKey,
  type ThemeColors,
  type ThemeDefinition,
} from "../../../lib/theme/tokens";
import { isFontKey, validateThemeDraft } from "../../../lib/theme/validation";
import type { MutationOutcome } from "./admin-mutation";

/**
 * Persistencia del tema del sitio (`specs/tema-sitio` D2/D11).
 *
 * Las mutaciones asumen la TX abierta por `runAdminMutation` (sin BEGIN/COMMIT
 * acá): lock de la fila singleton, check de `expectedVersion`, upsert
 * condicional e inserción del snapshot histórico en la misma TX. Nunca DELETE.
 */

const THEME_COLUMNS =
  "color_brand, color_bg, color_surface, color_text, color_muted, color_action, color_success, color_warning, color_danger, font_key, is_active, version";

type SiteThemeRow = {
  color_brand: string;
  color_bg: string;
  color_surface: string;
  color_text: string;
  color_muted: string;
  color_action: string;
  color_success: string;
  color_warning: string;
  color_danger: string;
  font_key: string;
  is_active: boolean;
  version: number;
};

type SiteThemeVersionSnapshotRow = {
  color_brand: string;
  color_bg: string;
  color_surface: string;
  color_text: string;
  color_muted: string;
  color_action: string;
  color_success: string;
  color_warning: string;
  color_danger: string;
  font_key: string;
};

type ThemeVersionRow = {
  version: number;
  change_kind: "publish" | "restore" | "reset";
  created_at: Date | string;
  changed_by: string | null;
  full_name: string | null;
  restored_from_version: number | null;
};

export type ThemeAuditState = {
  colors: ThemeColors;
  fontKey: FontKey;
  version: number;
  isActive: boolean;
};

export type ThemeReadState = {
  theme: ThemeDefinition | null;
  source: "custom" | "default";
  version: number;
  isActive: boolean;
};

export type ThemeVersionRecord = {
  version: number;
  changeKind: "publish" | "restore" | "reset";
  createdAt: string;
  actor: { id: string; fullName: string | null } | null;
  restoredFromVersion: number | null;
};

export type PublishThemeData = {
  version: number;
  theme: ThemeDefinition;
  isActive: true;
};

export type RestoreThemeData = {
  version: number;
  theme: ThemeDefinition;
  restoredFromVersion: number;
};

export type ResetThemeData = {
  version: number;
  noop: boolean;
};

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "23505"
  );
}

function iso(value: Date | string): string {
  return (value instanceof Date ? value : new Date(value)).toISOString();
}

function rowColors(row: {
  color_brand: string;
  color_bg: string;
  color_surface: string;
  color_text: string;
  color_muted: string;
  color_action: string;
  color_success: string;
  color_warning: string;
  color_danger: string;
}): ThemeColors {
  return {
    brand: row.color_brand,
    bg: row.color_bg,
    surface: row.color_surface,
    text: row.color_text,
    muted: row.color_muted,
    action: row.color_action,
    success: row.color_success,
    warning: row.color_warning,
    danger: row.color_danger,
  };
}

function rowThemeInput(row: SiteThemeVersionSnapshotRow) {
  return {
    colors: rowColors(row),
    fontKey: row.font_key,
  };
}

function parseFontKey(value: string): FontKey {
  if (!isFontKey(value)) throw new BusinessError(THEME_INVALID);
  return value;
}

function normalizeTheme(input: ThemeDefinition): ThemeDefinition {
  const validation = validateThemeDraft(input);
  if (!validation.ok || validation.theme === null) {
    throw new BusinessError(THEME_INVALID);
  }
  return validation.theme;
}

const defaultsValidation = validateThemeDraft(THEME_DEFAULTS);
if (!defaultsValidation.ok || defaultsValidation.theme === null) {
  throw new Error("THEME_DEFAULTS no pasa la validación de tema");
}
const DEFAULT_THEME: ThemeDefinition = defaultsValidation.theme;

function toAuditState(row: SiteThemeRow): ThemeAuditState {
  return {
    colors: rowColors(row),
    fontKey: parseFontKey(row.font_key),
    version: row.version,
    isActive: row.is_active,
  };
}

function isDefaultRow(row: SiteThemeRow): boolean {
  if (row.is_active || row.font_key !== DEFAULT_THEME.fontKey) return false;
  const colors = rowColors(row);
  for (const key of THEME_COLOR_KEYS) {
    if (colors[key].toLowerCase() !== DEFAULT_THEME.colors[key].toLowerCase()) {
      return false;
    }
  }
  return true;
}

function assertExpectedVersion(current: number, expected: number): void {
  if (current !== expected) {
    throw new BusinessError(
      THEME_CONFLICT,
      `versión vigente ${current}, esperada ${expected}`,
    );
  }
}

async function lockCurrent(client: PoolClient): Promise<SiteThemeRow | null> {
  const result = await client.query<SiteThemeRow>(
    `SELECT ${THEME_COLUMNS} FROM site_theme WHERE id = true FOR UPDATE`,
  );
  return result.rows[0] ?? null;
}

async function writeThemeRow(
  client: PoolClient,
  theme: ThemeDefinition,
  expectedVersion: number,
  isActive: boolean,
  actorId: string,
): Promise<number> {
  const colors = theme.colors;
  const nextVersion = expectedVersion + 1;
  try {
    const result = await client.query<{ version: number }>(
      `INSERT INTO site_theme
         (id, color_brand, color_bg, color_surface, color_text, color_muted,
          color_action, color_success, color_warning, color_danger,
          font_key, is_active, version, updated_by, updated_at)
       VALUES (true, $1, $2, $3, $4, $5, $6, $7, $8, $9,
               $10, $11, $12, $13, now())
       ON CONFLICT (id) DO UPDATE SET
         color_brand = EXCLUDED.color_brand,
         color_bg = EXCLUDED.color_bg,
         color_surface = EXCLUDED.color_surface,
         color_text = EXCLUDED.color_text,
         color_muted = EXCLUDED.color_muted,
         color_action = EXCLUDED.color_action,
         color_success = EXCLUDED.color_success,
         color_warning = EXCLUDED.color_warning,
         color_danger = EXCLUDED.color_danger,
         font_key = EXCLUDED.font_key,
         is_active = EXCLUDED.is_active,
         version = site_theme.version + 1,
         updated_by = EXCLUDED.updated_by,
         updated_at = now()
       WHERE site_theme.version = $14
       RETURNING version`,
      [
        colors.brand,
        colors.bg,
        colors.surface,
        colors.text,
        colors.muted,
        colors.action,
        colors.success,
        colors.warning,
        colors.danger,
        theme.fontKey,
        isActive,
        nextVersion,
        actorId,
        expectedVersion,
      ],
    );
    const version = result.rows[0]?.version;
    if (version === undefined) throw new BusinessError(THEME_CONFLICT);
    return version;
  } catch (error) {
    if (isUniqueViolation(error)) throw new BusinessError(THEME_CONFLICT);
    throw error;
  }
}

async function insertHistory(
  client: PoolClient,
  theme: ThemeDefinition,
  version: number,
  changeKind: "publish" | "restore" | "reset",
  restoredFromVersion: number | null,
  actorId: string,
): Promise<void> {
  const colors = theme.colors;
  try {
    await client.query(
      `INSERT INTO site_theme_versions
         (version, color_brand, color_bg, color_surface, color_text, color_muted,
          color_action, color_success, color_warning, color_danger,
          font_key, change_kind, restored_from_version, changed_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
               $11, $12, $13, $14)`,
      [
        version,
        colors.brand,
        colors.bg,
        colors.surface,
        colors.text,
        colors.muted,
        colors.action,
        colors.success,
        colors.warning,
        colors.danger,
        theme.fontKey,
        changeKind,
        restoredFromVersion,
        actorId,
      ],
    );
  } catch (error) {
    if (isUniqueViolation(error)) throw new BusinessError(THEME_CONFLICT);
    throw error;
  }
}

export async function publishTheme(
  client: PoolClient,
  input: { expectedVersion: number; theme: ThemeDefinition },
  actorId: string,
): Promise<MutationOutcome<PublishThemeData>> {
  const theme = normalizeTheme(input.theme);
  const current = await lockCurrent(client);
  assertExpectedVersion(current?.version ?? 0, input.expectedVersion);

  const version = await writeThemeRow(
    client,
    theme,
    input.expectedVersion,
    true,
    actorId,
  );
  await insertHistory(client, theme, version, "publish", null, actorId);

  const before = current ? toAuditState(current) : null;
  const data: PublishThemeData = { version, theme, isActive: true };
  const after: ThemeAuditState = {
    colors: theme.colors,
    fontKey: theme.fontKey,
    version,
    isActive: true,
  };
  return { entityId: "true", before, after, data };
}
