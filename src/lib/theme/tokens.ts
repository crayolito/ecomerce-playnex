/**
 * Tokens del tema del sitio (specs/tema-sitio D1).
 *
 * Módulo isomorfo: lo consumen el server (emisión/validación) y el cliente
 * (editor/preview). Prohibido importar `server-only`, `pg` o APIs de Next.
 */

export const THEME_COLOR_KEYS = [
  "brand",
  "bg",
  "surface",
  "text",
  "muted",
  "action",
  "success",
  "warning",
  "danger",
] as const;

export type ThemeColorKey = (typeof THEME_COLOR_KEYS)[number];

/**
 * Hex validado por `normalizeHex` y por el CHECK de la BD. Alias de `string`
 * a propósito: un tipo plantilla obligaría a casts para salir de un regex.
 */
export type HexColor = string;

/** Claves de fuente cerradas (case-sensitive): contrato con Zod, SQL y layout. */
export const FONT_KEYS = ["sora", "inter", "manrope"] as const;

export type FontKey = (typeof FONT_KEYS)[number];

export const FONT_CSS_VAR: Record<FontKey, string> = {
  sora: "--font-sora",
  inter: "--font-inter",
  manrope: "--font-manrope",
};

export type ThemeColors = Record<ThemeColorKey, HexColor>;

export type ThemeDefinition = {
  colors: ThemeColors;
  fontKey: FontKey;
};

export type ThemeSnapshot = {
  theme: ThemeDefinition;
  /** Derivado determinista de `action`, `bg` y `surface`; nunca se persiste. */
  actionText: HexColor;
  version: number;
  isActive: boolean;
};

/**
 * Valores por defecto: los 9 colores actuales de `src/app/globals.css` +
 * fuente Sora. Los literales se conservan tal cual (p. ej. `#0B0F19`): el test
 * de paridad los compara case-insensitive contra el CSS.
 */
export const THEME_DEFAULTS: ThemeDefinition = {
  colors: {
    brand: "#000295",
    bg: "#0B0F19",
    surface: "#151c2b",
    text: "#FFFFFF",
    muted: "#94aeb8",
    action: "#2563EB",
    success: "#34d399",
    warning: "#fbbf24",
    danger: "#f87171",
  },
  fontKey: "sora",
};
