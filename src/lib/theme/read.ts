import "server-only";

import { unstable_cache } from "next/cache";
import type { Queryable } from "../db/queryable";
import { getPool } from "../db/pool";
import { newCorrelationId } from "../errors/correlation";
import { describeError, logEvent } from "../log/app-log";
import { SITE_THEME_TAG } from "./cache-tag";
import type { ThemeSnapshot } from "./tokens";
import { validateThemeDraft } from "./validation";

/**
 * Lector cacheado del tema activo (specs/tema-sitio D3).
 *
 * La fila activa se valida con las mismas funciones puras que la publicación:
 * si una fila manual quedó corrupta o sin contraste, se loguea
 * `site_theme.read.invalid` (sin valores del tema) y el sitio usa el default.
 * El `try/catch` de `getActiveThemeSafe` vive FUERA del callback cacheado para
 * que un fallo de BD no quede cacheado y el próximo request reintente.
 */

export type SiteThemeRow = {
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

type ThemeLogger = typeof logEvent;

/**
 * Convierte una fila de `site_theme` en snapshot validado o `null` si el
 * contenido no pasa forma/hex/fuente/contraste. Puro salvo por el log de
 * rechazo; exportado para tests y para la lectura directa sin caché.
 */
export function toThemeSnapshot(
  row: SiteThemeRow | undefined,
  logger: ThemeLogger = logEvent,
): ThemeSnapshot | null {
  if (!row) return null;
  const validation = validateThemeDraft({
    colors: {
      brand: row.color_brand,
      bg: row.color_bg,
      surface: row.color_surface,
      text: row.color_text,
      muted: row.color_muted,
      action: row.color_action,
      success: row.color_success,
      warning: row.color_warning,
      danger: row.color_danger,
    },
    fontKey: row.font_key,
  });
  if (!validation.ok) {
    logger("warn", "site_theme.read.invalid", {
      correlationId: newCorrelationId(),
      version: row.version,
      fields: Object.keys(validation.failures).sort().join(","),
    });
    return null;
  }
  if (!Number.isInteger(row.version) || row.version < 1 || !row.is_active) {
    logger("warn", "site_theme.read.invalid", {
      correlationId: newCorrelationId(),
      version: row.version,
      fields: "row",
    });
    return null;
  }
  return {
    theme: validation.theme,
    actionText: validation.actionText,
    version: row.version,
    isActive: true,
  };
}

export async function readThemeRow(
  db: Queryable,
  logger: ThemeLogger = logEvent,
): Promise<ThemeSnapshot | null> {
  const result = await db.query<SiteThemeRow>(
    `SELECT color_brand, color_bg, color_surface, color_text, color_muted,
            color_action, color_success, color_warning, color_danger,
            font_key, is_active, version
       FROM site_theme
      WHERE id = true AND is_active = true`,
  );
  return toThemeSnapshot(result.rows[0], logger);
}

const getCachedActiveTheme = unstable_cache(
  async () => readThemeRow(getPool()),
  ["site-theme"],
  { tags: [SITE_THEME_TAG], revalidate: false },
);

export type ActiveThemeReadDeps = {
  /** Inyección para tests del modo degradado; por defecto usa la caché de Next. */
  read?: () => Promise<ThemeSnapshot | null>;
  logger?: ThemeLogger;
};

/**
 * Lectura segura para SSR: si la BD falla o el tema es inválido devuelve
 * `null` (⇒ default de código), nunca rompe el render con un 500 cosmético.
 */
export async function getActiveThemeSafe(
  deps: ActiveThemeReadDeps = {},
): Promise<ThemeSnapshot | null> {
  const logger = deps.logger ?? logEvent;
  try {
    return deps.read ? await deps.read() : await getCachedActiveTheme();
  } catch (error) {
    logger("error", "site_theme.read.failed", {
      correlationId: newCorrelationId(),
      message: describeError(error),
    });
    return null;
  }
}
