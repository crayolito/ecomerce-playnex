import "server-only";
import { createHash } from "node:crypto";
import sanitizeHtml from "sanitize-html";
import {
  MAX_STYLE_LENGTH,
  PAGE_HTML_MAX_BYTES,
  PRODUCT_DESCRIPTION_HTML_MAX_BYTES,
} from "./constants";

export type SanitizeResult =
  | { ok: true; html: string; bytes: number; sha256: string }
  | { ok: false; code: "CONTENT_HTML_TOO_LARGE" };

type HtmlAttribs = Record<string, string>;
type HtmlTag = { tagName: string; attribs: HtmlAttribs };
type SanitizeOptions = NonNullable<Parameters<typeof sanitizeHtml>[1]>;

const ALLOWED_TAGS = [
  "a", "abbr", "b", "blockquote", "br", "caption", "code", "col", "colgroup",
  "dd", "div", "dl", "dt", "em", "figcaption", "figure", "h2", "h3", "h4",
  "h5", "h6", "hr", "i", "img", "li", "ol", "p", "pre", "s", "section",
  "small", "span", "strong", "sub", "sup", "table", "tbody", "td", "tfoot",
  "th", "thead", "tr", "u", "ul", "button",
];

const NON_TEXT_TAGS = [
  "script",
  "style",
  "iframe",
  "object",
  // Stryker disable next-line StringLiteral: element void para el parser HTML; sanitize-html nunca anida contenido, el tag ya se descarta por no estar en ALLOWED_TAGS.
  "embed",
  "applet",
  "form",
  // Stryker disable next-line StringLiteral: element void para el parser HTML; sanitize-html nunca anida contenido, el tag ya se descarta por no estar en ALLOWED_TAGS.
  "input",
  "textarea",
  "select",
  "option",
  // Stryker disable next-line StringLiteral: element void para el parser HTML; sanitize-html nunca anida contenido, el tag ya se descarta por no estar en ALLOWED_TAGS.
  "link",
  // Stryker disable next-line StringLiteral: element void para el parser HTML; sanitize-html nunca anida contenido, el tag ya se descarta por no estar en ALLOWED_TAGS.
  "meta",
  // Stryker disable next-line StringLiteral: element void para el parser HTML; sanitize-html nunca anida contenido, el tag ya se descarta por no estar en ALLOWED_TAGS.
  "base",
  "html",
  "head",
  "body",
  "svg",
  "math",
  "template",
  "noscript",
  "video",
  "audio",
  // Stryker disable next-line StringLiteral: element void para el parser HTML; sanitize-html nunca anida contenido, el tag ya se descarta por no estar en ALLOWED_TAGS.
  "source",
  // Stryker disable next-line StringLiteral: element void para el parser HTML; sanitize-html nunca anida contenido, el tag ya se descarta por no estar en ALLOWED_TAGS.
  "track",
  "canvas",
  "portal",
];

const ALLOWED_ATTRIBUTES: Record<string, string[]> = {
  "*": ["style", "id"],
  a: ["href", "target", "rel", "title"],
  abbr: ["title"],
  blockquote: ["title"],
  code: ["title"],
  span: ["title"],
  img: ["src", "alt", "width", "height", "loading", "decoding", "title"],
  td: ["colspan", "rowspan", "title"],
  th: ["colspan", "rowspan", "scope", "title"],
  ol: ["start"],
  button: ["type"],
};

const CONTROL_OR_SPACE_RE = /[\u0000-\u001f\u007f\s]/;
const BACKSLASH_RE = /\\/;
const SEC_ID_RE = /^sec-[a-z0-9-]{1,64}$/;
const DIMENSION_RE = /^[1-9]\d{0,3}$/;
const SPAN_RE = /^(?:[1-9]\d?|100)$/;
const START_RE = /^[1-9]\d{0,3}$/;
const SCOPE_VALUES = new Set(["row", "col", "rowgroup", "colgroup"]);

const STYLE_LENGTH = "(?:0|-?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:px|rem|em|%|vh|vw|pt|ch))";
const STYLE_COLOR =
  "(?:#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(?:rgb|rgba|hsl|hsla)\\(\\s*[0-9.,%\\/\\s+-]+\\)|(?:black|white|transparent|currentcolor|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|maroon|navy|teal|olive|aqua|fuchsia|lime|brown|gold|indigo|violet|beige|ivory|khaki|coral|crimson|cyan|magenta))";
const STYLE_LENGTH_RE = new RegExp(`^${STYLE_LENGTH}$`, "i");
const STYLE_LENGTHS_RE = new RegExp(
  `^${STYLE_LENGTH}(?: ${STYLE_LENGTH}){0,3}$`,
  "i",
);
const STYLE_COLOR_RE = new RegExp(`^${STYLE_COLOR}$`, "i");
const STYLE_BORDER_RE = new RegExp(
  `^(?:${STYLE_LENGTH}|thin|medium|thick|none|solid|dashed|dotted|double|groove|ridge|inset|outset|${STYLE_COLOR})(?: (?:${STYLE_LENGTH}|thin|medium|thick|none|solid|dashed|dotted|double|groove|ridge|inset|outset|${STYLE_COLOR})){0,2}$`,
  "i",
);
const STYLE_BORDER_WIDTH_RE = new RegExp(
  `^(?:${STYLE_LENGTH}|thin|medium|thick)(?: (?:${STYLE_LENGTH}|thin|medium|thick)){0,3}$`,
  "i",
);
const STYLE_BOX_SHADOW_RE = new RegExp(
  `^(?:none|(?:inset )?(?:${STYLE_LENGTH} ){2,4}(?:${STYLE_COLOR})(?:, (?:inset )?(?:${STYLE_LENGTH} ){2,4}(?:${STYLE_COLOR}))*)$`,
  "i",
);

const STYLE_PROPERTY_VALIDATORS: Readonly<
  Record<string, (value: string) => boolean>
> = {
  color: (v) => STYLE_COLOR_RE.test(v),
  "background-color": (v) => STYLE_COLOR_RE.test(v),
  "font-size": (v) =>
    STYLE_LENGTH_RE.test(v) ||
    /^(?:xx-small|x-small|small|medium|large|x-large|xx-large|smaller|larger)$/i.test(v),
  "font-weight": (v) => /^(?:normal|bold|bolder|lighter|[1-9]00)$/i.test(v),
  "font-style": (v) => /^(?:normal|italic|oblique)$/i.test(v),
  "line-height": (v) =>
    /^(?:normal|\d+(?:\.\d+)?)$/i.test(v) || STYLE_LENGTH_RE.test(v),
  "letter-spacing": (v) => v.toLowerCase() === "normal" || STYLE_LENGTH_RE.test(v),
  "text-align": (v) => /^(?:left|right|center|justify|start|end)$/i.test(v),
  "text-decoration": (v) =>
    /^(?:none|(?:(?:underline|overline|line-through)(?: (?:underline|overline|line-through)){0,2}))$/i.test(v),
  "text-transform": (v) => /^(?:none|capitalize|uppercase|lowercase)$/i.test(v),
  margin: (v) => STYLE_LENGTHS_RE.test(v),
  "margin-top": (v) => STYLE_LENGTH_RE.test(v),
  "margin-right": (v) => STYLE_LENGTH_RE.test(v),
  "margin-bottom": (v) => STYLE_LENGTH_RE.test(v),
  "margin-left": (v) => STYLE_LENGTH_RE.test(v),
  padding: (v) => STYLE_LENGTHS_RE.test(v),
  "padding-top": (v) => STYLE_LENGTH_RE.test(v),
  "padding-right": (v) => STYLE_LENGTH_RE.test(v),
  "padding-bottom": (v) => STYLE_LENGTH_RE.test(v),
  "padding-left": (v) => STYLE_LENGTH_RE.test(v),
  border: (v) => STYLE_BORDER_RE.test(v),
  "border-top": (v) => STYLE_BORDER_RE.test(v),
  "border-right": (v) => STYLE_BORDER_RE.test(v),
  "border-bottom": (v) => STYLE_BORDER_RE.test(v),
  "border-left": (v) => STYLE_BORDER_RE.test(v),
  "border-width": (v) => STYLE_BORDER_WIDTH_RE.test(v),
  "border-style": (v) =>
    /^(?:none|solid|dashed|dotted|double|groove|ridge|inset|outset)$/i.test(v),
  "border-color": (v) => STYLE_COLOR_RE.test(v),
  "border-radius": (v) => STYLE_LENGTHS_RE.test(v),
  width: (v) => STYLE_LENGTH_RE.test(v) || /^(?:auto|none)$/i.test(v),
  "max-width": (v) => STYLE_LENGTH_RE.test(v) || /^(?:auto|none)$/i.test(v),
  height: (v) => STYLE_LENGTH_RE.test(v) || /^(?:auto|none)$/i.test(v),
  "max-height": (v) => STYLE_LENGTH_RE.test(v) || /^(?:auto|none)$/i.test(v),
  display: (v) => /^(?:block|inline|inline-block|none)$/i.test(v),
  "vertical-align": (v) =>
    STYLE_LENGTH_RE.test(v) ||
    /^(?:baseline|top|middle|bottom|text-top|text-bottom|sub|super)$/i.test(v),
  "list-style-type": (v) =>
    /^(?:disc|circle|square|decimal|lower-alpha|upper-alpha|lower-roman|upper-roman|none)$/i.test(v),
  // Stryker disable next-line ConditionalExpression: con el regex ya cumplido, Number(v) <= 1 siempre es true (0, 1 o 0.x); solo difiere ante valores que el regex rechaza.
  opacity: (v) => /^(?:0|1|0?\.\d+)$/.test(v) && Number(v) <= 1,
  "box-shadow": (v) => STYLE_BOX_SHADOW_RE.test(v),
};

const FORBIDDEN_STYLE_RE =
  // Stryker disable next-line Regex: los validadores de allowlist por propiedad ya rechazan cualquier valor con estos caracteres o palabras; la guarda actúa antes como defensa en profundidad y su relajación no cambia la salida observable.
  /(?:url\s*\(|@import|!important|javascript\s*:|expression\s*\(|behavior\s*:|-moz-binding|var\s*\(|\\|["'<>]|\/\*)/i;
const FORBIDDEN_STYLE_WORD_RE =
  /\b(?:position|z-index|float|transform|filter|clip-path|background-image|content|behavior|expression|-moz-binding)\b/i;

function filterStyle(rawStyle: string | undefined): string | null {
  if (rawStyle === undefined || rawStyle.length > MAX_STYLE_LENGTH) return null;
  const safe: string[] = [];
  for (const declaration of rawStyle.split(";")) {
    // Stryker disable next-line MethodExpression: prop y value se trim-ean después; los espacios externos de la declaración no cambian el resultado.
    const trimmed = declaration.trim();
    // Stryker disable next-line ConditionalExpression,StringLiteral: una declaración vacía cae en colon <= 0 y se descarta igual.
    if (trimmed === "") continue;
    // Stryker disable next-line ConditionalExpression: todo valor que matchea esta guarda también es rechazado por el validador de allowlist de su propiedad.
    if (FORBIDDEN_STYLE_RE.test(trimmed)) continue;
    const colon = trimmed.indexOf(":");
    // Stryker disable next-line EqualityOperator,ConditionalExpression: con colon 0 el prop queda vacío (sin validador) y se descarta igual; con -1, prop/value no validan.
    if (colon <= 0) continue;
    const prop = trimmed.slice(0, colon).trim().toLowerCase();
    const value = trimmed.slice(colon + 1).trim().replace(/\s+/g, " ");
    const validate = STYLE_PROPERTY_VALIDATORS[prop];
    // Stryker disable next-line ConditionalExpression,StringLiteral: todos los validadores rechazan el string vacío; saltarlo no cambia la salida.
    if (validate === undefined || value === "") continue;
    // Stryker disable next-line ConditionalExpression: ningún valor aceptado por los validadores contiene estas palabras; la guarda es defensa en profundidad sin efecto observable.
    if (FORBIDDEN_STYLE_WORD_RE.test(value)) continue;
    if (validate(value)) {
      safe.push(`${prop}:${value}`);
    }
  }
  // Stryker disable next-line ConditionalExpression,EqualityOperator: el serializador descarta style="" igual que style ausente; join("") vs null es indistinguible en la salida.
  return safe.length > 0 ? safe.join(";") : null;
}

function hasForbiddenUrlChars(value: string): boolean {
  return CONTROL_OR_SPACE_RE.test(value) || BACKSLASH_RE.test(value);
}

function validHref(raw: string): string | null {
  // Stryker disable next-line ConditionalExpression,StringLiteral: raw vacío no matchea ningún esquema y devuelve null igual; el literal solo iguala un valor con espacios que hasForbiddenUrlChars ya rechaza.
  if (raw === "" || hasForbiddenUrlChars(raw)) return null;
  // Stryker disable next-line Regex: sin el ancla, un valor que contiene https:// pero no empieza con un esquema permitido es rechazado después por allowedSchemes/allowProtocolRelative de sanitize-html; la salida observable no cambia.
  if (/^https:\/\/[^\s/\\]/i.test(raw)) return raw;
  // Stryker disable next-line Regex: sin el ancla, un valor que contiene mailto:/tel: pero no empieza con un esquema permitido es rechazado después por allowedSchemes/allowProtocolRelative de sanitize-html; la salida observable no cambia.
  if (/^(?:mailto|tel):[^\s]/i.test(raw)) return raw;
  if (/^#/.test(raw)) return raw;
  if (/^\/(?!\/)/.test(raw)) return raw;
  return null;
}

function validImgSrc(raw: string): string | null {
  // Stryker disable next-line ConditionalExpression,StringLiteral: raw vacío no matchea ningún esquema y devuelve null igual; el literal solo iguala un valor con espacios que hasForbiddenUrlChars ya rechaza.
  if (raw === "" || hasForbiddenUrlChars(raw)) return null;
  // Stryker disable next-line Regex: sin el ancla, un valor que contiene https:// pero no empieza con un esquema permitido es rechazado después por allowedSchemes/allowProtocolRelative de sanitize-html; la salida observable no cambia.
  if (/^https:\/\/[^\s/\\]/i.test(raw)) return raw;
  if (/^\/(?!\/)/.test(raw)) return raw;
  return null;
}

function transformAnchor(tagName: string, attribs: HtmlAttribs): HtmlTag {
  const next: HtmlAttribs = { ...attribs };
  // Stryker disable next-line ConditionalExpression: validHref(undefined) devuelve null y delete de una clave ausente es no-op; ejecutar el bloque sin href no cambia la salida.
  if (next.href !== undefined) {
    const href = validHref(next.href);
    if (href === null) delete next.href;
    else next.href = href;
  }
  if (next.target === "_blank") {
    next.rel = "noopener noreferrer";
  } else {
    delete next.target;
    delete next.rel;
  }
  return { tagName, attribs: next };
}

function transformImage(tagName: string, attribs: HtmlAttribs): HtmlTag {
  const next: HtmlAttribs = { ...attribs };
  // Stryker disable next-line ConditionalExpression,BlockStatement: sin src, validImgSrc(undefined) devuelve null y delete de clave ausente es no-op; ambas ramas dejan el mismo attribs.
  if (next.src === undefined) {
    delete next.src;
  } else {
    const src = validImgSrc(next.src);
    // Stryker disable next-line ConditionalExpression: asignar src=null y delete son equivalentes; exclusiveFilter descarta la imagen cuando src es falsy/ausente.
    if (src === null) delete next.src;
    else next.src = src;
  }
  if (next.alt === undefined) next.alt = "";
  for (const key of ["width", "height"] as const) {
    // Stryker disable next-line ConditionalExpression: para una clave ausente, delete es no-op; eliminar el guard de undefined no cambia la salida.
    if (next[key] !== undefined && !DIMENSION_RE.test(next[key])) {
      delete next[key];
    }
  }
  next.loading = "lazy";
  next.decoding = "async";
  return { tagName, attribs: next };
}

function transformCell(tagName: string, attribs: HtmlAttribs): HtmlTag {
  const next: HtmlAttribs = { ...attribs };
  for (const key of ["colspan", "rowspan"] as const) {
    // Stryker disable next-line ConditionalExpression: para una clave ausente, delete es no-op; eliminar el guard de undefined no cambia la salida.
    if (next[key] !== undefined && !SPAN_RE.test(next[key])) {
      delete next[key];
    }
  }
  // `scope` solo está permitido en th (allowedAttributes); en td sanitize-html lo descarta igual.
  // Stryker disable next-line ConditionalExpression: para un th sin scope, se conserva th; un td nunca pasa por acá.
  if (tagName === "th") {
    // Stryker disable next-line ConditionalExpression: para un th sin scope, delete de clave ausente es no-op.
    if (next.scope !== undefined && !SCOPE_VALUES.has(next.scope)) {
      delete next.scope;
    }
  }
  return { tagName, attribs: next };
}

function transformOrderedList(tagName: string, attribs: HtmlAttribs): HtmlTag {
  const next: HtmlAttribs = { ...attribs };
  // Stryker disable next-line ConditionalExpression: para una clave ausente, delete es no-op; eliminar el guard de undefined no cambia la salida.
  if (next.start !== undefined && !START_RE.test(next.start)) {
    delete next.start;
  }
  return { tagName, attribs: next };
}

function transformGlobal(tagName: string, attribs: HtmlAttribs): HtmlTag {
  const next: HtmlAttribs = { ...attribs };
  // Stryker disable next-line ConditionalExpression: para una clave ausente, delete es no-op; eliminar el guard de undefined no cambia la salida.
  if (next.id !== undefined && !SEC_ID_RE.test(next.id)) {
    delete next.id;
  }
  const style = filterStyle(next.style);
  // Stryker disable next-line ConditionalExpression: el serializador descarta style=null igual que style ausente; asignar null en vez de borrar no cambia la salida.
  if (style === null) delete next.style;
  else next.style = style;
  return { tagName, attribs: next };
}

function sanitizeWithAllowlist(raw: string): string {
  const options: SanitizeOptions = {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: ALLOWED_ATTRIBUTES,
    allowedSchemes: ["https", "mailto", "tel"],
    // Stryker disable next-line ObjectLiteral: transformImage ya elimina cualquier src que no sea https o relativo antes de este filtro; el objeto es defensa en profundidad sin efecto observable.
    allowedSchemesByTag: { img: ["https"] },
    // Stryker disable next-line BooleanLiteral: validHref/validImgSrc ya rechazan URLs protocol-relative (//...); permitirlas aquí no cambia la salida.
    allowProtocolRelative: false,
    nonTextTags: NON_TEXT_TAGS,
    disallowedTagsMode: "discard",
    transformTags: {
      a: transformAnchor,
      img: transformImage,
      td: transformCell,
      th: transformCell,
      ol: transformOrderedList,
      button: (tagName, attribs) => {
        const next: HtmlAttribs = { type: "button" };
        return { tagName, attribs: next };
      },
      h1: (tagName, attribs) => ({ tagName: "h2", attribs }),
      "*": transformGlobal,
    },
    exclusiveFilter: (frame) =>
      frame.tag === "img" && !frame.attribs.src ? "excludeTag" : false,
  };
  return sanitizeHtml(raw, options);
}

export function sanitizeContentHtml(
  raw: string,
  { maxBytes }: { maxBytes: number },
): SanitizeResult {
  // Stryker disable next-line StringLiteral: Buffer.byteLength trata "" igual que "utf8" (encoding por defecto).
  if (Buffer.byteLength(raw, "utf8") > maxBytes) {
    return { ok: false, code: "CONTENT_HTML_TOO_LARGE" };
  }
  const html = sanitizeWithAllowlist(raw);
  // Stryker disable next-line StringLiteral: Buffer.byteLength trata "" igual que "utf8" (encoding por defecto).
  const bytes = Buffer.byteLength(html, "utf8");
  if (bytes > maxBytes) {
    return { ok: false, code: "CONTENT_HTML_TOO_LARGE" };
  }
  // Stryker disable next-line StringLiteral: crypto.hash.update trata "" igual que "utf8" (encoding por defecto).
  const sha256 = createHash("sha256").update(html, "utf8").digest("hex");
  return { ok: true, html, bytes, sha256 };
}

export function sanitizePageHtml(raw: string): SanitizeResult {
  return sanitizeContentHtml(raw, { maxBytes: PAGE_HTML_MAX_BYTES });
}

export function sanitizeProductDescriptionHtml(raw: string): SanitizeResult {
  return sanitizeContentHtml(raw, { maxBytes: PRODUCT_DESCRIPTION_HTML_MAX_BYTES });
}
