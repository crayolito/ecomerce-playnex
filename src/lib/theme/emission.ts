import { deriveActionText } from "./derive-action-text";
import {
  FONT_CSS_VAR,
  THEME_DEFAULTS,
  type FontKey,
  type HexColor,
  type ThemeDefinition,
  type ThemeSnapshot,
} from "./tokens";

/**
 * Emisión SSR del tema (specs/tema-sitio D4/D1).
 *
 * Devuelve exactamente 11 custom properties (9 colores + `--color-action-text`
 * derivado + `--font-site`). El default activo no se emite: el layout recibe
 * `undefined` y React no agrega atributo `style` al `<html>`.
 */

export type ThemeCssVars = {
  "--color-brand": string;
  "--color-bg": string;
  "--color-surface": string;
  "--color-text": string;
  "--color-muted": string;
  "--color-action": string;
  "--color-action-text": string;
  "--color-success": string;
  "--color-warning": string;
  "--color-danger": string;
  "--font-site": string;
};

export function fontSiteVar(fontKey: FontKey): string {
  return `var(${FONT_CSS_VAR[fontKey]})`;
}

export function themeToCssVars(
  theme: ThemeDefinition,
  actionText: HexColor,
): ThemeCssVars {
  return {
    "--color-brand": theme.colors.brand,
    "--color-bg": theme.colors.bg,
    "--color-surface": theme.colors.surface,
    "--color-text": theme.colors.text,
    "--color-muted": theme.colors.muted,
    "--color-action": theme.colors.action,
    "--color-action-text": actionText,
    "--color-success": theme.colors.success,
    "--color-warning": theme.colors.warning,
    "--color-danger": theme.colors.danger,
    "--font-site": fontSiteVar(theme.fontKey),
  };
}

export function buildThemeStyle(
  snapshot: ThemeSnapshot | null,
): ThemeCssVars | undefined {
  if (snapshot === null || !snapshot.isActive) return undefined;
  return themeToCssVars(snapshot.theme, snapshot.actionText);
}

const defaultActionText = deriveActionText(THEME_DEFAULTS.colors);
if (defaultActionText === null) {
  throw new Error("THEME_DEFAULTS no deriva un action-text accesible");
}

/** El default siempre tiene un color accesible; se congela al cargar el módulo. */
export const DEFAULT_ACTION_TEXT: HexColor = defaultActionText;

/**
 * Snapshot del tema base para aislar el admin de un tema custom extremo
 * (D5): siempre activo, con la paleta de `THEME_DEFAULTS`.
 */
export const DEFAULT_SNAPSHOT: ThemeSnapshot = {
  theme: THEME_DEFAULTS,
  actionText: DEFAULT_ACTION_TEXT,
  version: 0,
  isActive: true,
};
