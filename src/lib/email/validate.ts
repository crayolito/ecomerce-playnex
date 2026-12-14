import type { TemplateErrorCode } from "./types";

/**
 * Primitivas del motor: escape, validación de URLs, saneado de valores y
 * gramática de tokens. Todo puro e isomorfo.
 */

const SUBJECT_MAX_LENGTH = 200;
const BODY_MAX_LENGTH = 20_000;

// Única gramática de token del motor: `{{nombre}}` con nombre exacto de la allowlist.
const TEMPLATE_TOKEN_SOURCE = "\\{\\{\\s*([A-Za-z][A-Za-z0-9_]{0,39})\\s*\\}\\}";

function tokenPattern(): RegExp {
  return new RegExp(TEMPLATE_TOKEN_SOURCE, "g");
}

/** Escapa para el HTML del correo. `&` primero: invertir el orden rompe el escape. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** URL usable en un `href`: solo http(s), sin userinfo y con host. */
export function assertHttpUrl(value: string): boolean {
  if (/\s/.test(value)) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.username !== "" || url.password !== "") return false;
  // Stryker disable next-line ConditionalExpression: WHATWG URL no acepta host vacío en http(s) (lanza antes); el chequeo es defensivo.
  return url.hostname !== "";
}

/** Normaliza un valor `text` (una línea) y aplica el límite de la allowlist. */
export function sanitizeTextValue(
  value: string,
  max: number,
): { ok: true; value: string } | { ok: false; code: TemplateErrorCode } {
  // Un `\r`/`\n` suelto debe morir acá: el valor se interpola en el asunto y en
  // el HTML, y un salto de línea en un header es inyección.
  const normalized = value.replace(/[\r\n]+/g, " ").replace(/\u0000/g, "").trim();
  if (normalized.length > max) return { ok: false, code: "VALUE_TOO_LONG" };
  return { ok: true, value: normalized };
}

/** Nombres de token en orden de aparición, sin repetir; el asunto primero. */
export function scanTemplateTokens(subject: string, body: string): string[] {
  const names: string[] = [];
  for (const source of [subject, body]) {
    for (const match of source.matchAll(tokenPattern())) {
      const name = match[1];
      if (!names.includes(name)) names.push(name);
    }
  }
  return names;
}

/**
 * Una sola pasada: sustituye cada token sobre el string original. El reemplazo
 * no se vuelve a escanear, así un valor que contenga `{{...}}` sale literal.
 */
export function replaceTemplateTokens(
  template: string,
  replacer: (name: string, match: string) => string,
): string {
  return template.replace(tokenPattern(), (match, name: string) =>
    replacer(name, match),
  );
}

/** `null` si el asunto es válido; una línea de hasta 200 caracteres. */
export function validateSubject(value: string): TemplateErrorCode | null {
  if (value.trim().length === 0) return "SUBJECT_INVALID";
  if (/[\r\n]/.test(value)) return "SUBJECT_INVALID";
  if (value.trim().length > SUBJECT_MAX_LENGTH) return "SUBJECT_INVALID";
  return null;
}

/** `null` si el cuerpo es válido; no vacío y hasta 20.000 caracteres. */
export function validateBody(value: string): TemplateErrorCode | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) return "EMPTY_TEMPLATE";
  if (trimmed.length > BODY_MAX_LENGTH) return "TEMPLATE_TOO_LONG";
  return null;
}
