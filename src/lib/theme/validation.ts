import { z } from "zod";
import { deriveActionText } from "./derive-action-text";
import { evaluateContrast } from "./contrast";
import {
  FONT_KEYS,
  THEME_COLOR_KEYS,
  type FontKey,
  type HexColor,
  type ThemeColorKey,
  type ThemeDefinition,
} from "./tokens";


/**
 * Validación pura del tema (specs/tema-sitio D1/D3): forma estricta, hex
 * normalizado y guarda de contraste. Es la misma fuente para cliente
 * (preview) y servidor (precheck de actions), sin `server-only` ni `pg`.
 */

const HEX_PATTERN = /^#[0-9a-f]{6}$/;
const HEX_INPUT_PATTERN = /^#[0-9a-fA-F]{6}$/;

export function normalizeHex(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!HEX_INPUT_PATTERN.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

export const colorHexSchema = z
  .string()
  .transform((value) => value.trim().toLowerCase())
  .refine((value) => HEX_PATTERN.test(value), { message: "HEX_INVALID" });

export const themeColorsSchema = z.strictObject({
  brand: colorHexSchema,
  bg: colorHexSchema,
  surface: colorHexSchema,
  text: colorHexSchema,
  muted: colorHexSchema,
  action: colorHexSchema,
  success: colorHexSchema,
  warning: colorHexSchema,
  danger: colorHexSchema,
});

export const fontKeySchema = z.enum(FONT_KEYS);

export const themeSchema = z.strictObject({
  colors: themeColorsSchema,
  fontKey: fontKeySchema,
});

const COLOR_KEY_SET: ReadonlySet<string> = new Set(THEME_COLOR_KEYS);

function issueField(path: readonly PropertyKey[]): string {
  if (path.length === 0) return "_";
  const first = String(path[0]);
  const second = path.length > 1 ? String(path[1]) : "";
  if (first === "colors" && second && COLOR_KEY_SET.has(second)) return second;
  if (first === "colors" && second) return `colors.${second}`;
  return path.map((part) => String(part)).join(".");
}

export type ThemeValidationResult =
  | {
      ok: true;
      theme: ThemeDefinition;
      actionText: HexColor;
      failures: Record<string, string[]>;
    }
  | {
      ok: false;
      /** `null` ⇒ la forma/hex/fuente es inválida (THEME_INVALID). */
      theme: null;
      actionText: null;
      failures: Record<string, string[]>;
    }
  | {
      ok: false;
      /** Presente ⇒ forma válida pero el contraste bloqueó (THEME_CONTRAST_FAILED). */
      theme: ThemeDefinition;
      actionText: HexColor | null;
      failures: Record<string, string[]>;
    };

function zodFailures(error: z.ZodError): Record<string, string[]> {
  const failures: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issueField(issue.path);
    (failures[key] ??= []).push(issue.code);
  }
  return failures;
}

/**
 * Valida un borrador de tema completo: normaliza hex, deriva `action-text` y
 * evalúa los 14+2 pares. Si la derivación devuelve `null`, `evaluateContrast`
 * reporta fallo en ambos pares `action-text/*`.
 */
export function validateThemeDraft(input: unknown): ThemeValidationResult {
  const parsed = themeSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      theme: null,
      actionText: null,
      failures: zodFailures(parsed.error),
    };
  }
  const theme = parsed.data;
  const actionText = deriveActionText(theme.colors);
  const contrast = evaluateContrast(theme.colors, actionText);
  if (!contrast.ok || actionText === null) {
    return {
      ok: false,
      theme,
      actionText,
      failures: contrast.failures,
    };
  }
  return { ok: true, theme, actionText, failures: {} };
}

export function isThemeColorKey(value: string): value is ThemeColorKey {
  return COLOR_KEY_SET.has(value);
}

export function isFontKey(value: string): value is FontKey {
  return (FONT_KEYS as readonly string[]).includes(value);
}
