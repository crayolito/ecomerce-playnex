const SCRIPT_STYLE_RE = /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const COMMENT_RE = /<!--[\s\S]*?-->/g;
const BR_RE = /<br\s*\/?>/gi;
const BLOCK_RE =
  /<\/?(?:address|article|aside|blockquote|dd|div|dl|dt|figcaption|figure|footer|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|table|tbody|td|tfoot|th|thead|tr|ul)\b[^>]*>/gi;
const TAG_RE = /<\/?[a-zA-Z][^>]*>/g;
const ENTITY_RE = /&(?:#x([0-9a-f]+)|#(\d+)|(nbsp|quot|apos|lt|gt|amp));/gi;

function decodeEntities(input: string): string {
  return input.replace(ENTITY_RE, (_match, hex: string, dec: string, named: string) => {
    if (hex) {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    if (dec) {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    switch ((named ?? "").toLowerCase()) {
      case "nbsp":
        return " ";
      case "quot":
        return '"';
      case "apos":
        return "'";
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "amp":
        return "&";
      default:
        return "";
    }
  });
}

/**
 * Normaliza texto legacy que puede traer HTML embebido (`<br>`, `<p>`, etc.).
 * Convierte cortes de línea en espacios, descarta tags y scripts, y decodifica
 * entidades. El resultado es texto plano seguro para renderizar en React.
 */
export function normalizeLegacyDescriptionText(raw: string): string {
  if (!raw.trim()) return "";
  let text = decodeEntities(raw);
  text = text.replace(COMMENT_RE, " ").replace(SCRIPT_STYLE_RE, " ");
  text = text.replace(BR_RE, " ").replace(BLOCK_RE, " ");
  text = text.replace(TAG_RE, " ");
  return text.replace(/[\s\u00a0]+/g, " ").trim();
}

// Emojis y pictogramas de relleno que algunos proveedores mezclan en la
// descripción (no se tocan los datos de origen: solo la presentación).
const EMOJI_RE =
  /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}\u{1F1E6}-\u{1F1FF}]/gu;

/**
 * Presentación de descripción del PDP: texto plano, sin HTML legado y sin
 * emojis de relleno. No muta el dato persistido.
 */
export function cleanDescriptionForRender(raw: string): string {
  return normalizeLegacyDescriptionText(raw)
    .replace(EMOJI_RE, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}
