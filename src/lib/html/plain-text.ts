import "server-only";
import sanitizeHtml from "sanitize-html";

const BLOCK_BOUNDARY_RE =
  /<\/?(?:address|article|aside|blockquote|br|dd|div|dl|dt|figcaption|figure|footer|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|table|tbody|td|tfoot|th|thead|tr|ul)\b[^>]*>/gi;

function decodeEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

/**
 * Convierte HTML ya sanitizado a texto plano (sin DOM), colapsa whitespace,
 * recorta y trunca sin partir pares surrogados.
 */
export function htmlToPlainText(sanitizedHtml: string, maxChars: number): string {
  const limit = Number.isFinite(maxChars) ? Math.max(0, Math.trunc(maxChars)) : 0;
  if (limit === 0 || sanitizedHtml === "") return "";
  const withBoundaries = sanitizedHtml.replace(BLOCK_BOUNDARY_RE, " ");
  const stripped = sanitizeHtml(withBoundaries, {
    allowedTags: [],
    allowedAttributes: {},
    disallowedTagsMode: "discard",
  });
  const decoded = decodeEntities(stripped);
  const plain = decoded.replace(/[\s\u00a0]+/g, " ").trim();
  if (plain === "") return "";
  const chars = Array.from(plain);
  return chars.length > limit ? chars.slice(0, limit).join("") : plain;
}
