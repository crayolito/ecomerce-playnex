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
  "script", "style", "iframe", "object", "embed", "applet", "form", "input",
  "textarea", "select", "option", "link", "meta", "base", "html", "head",
  "body", "svg", "math", "template", "noscript", "video", "audio", "source",
  "track", "canvas", "portal",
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
  opacity: (v) => /^(?:0|1|0?\.\d+)$/.test(v) && Number(v) <= 1,
  "box-shadow": (v) => STYLE_BOX_SHADOW_RE.test(v),
};

const FORBIDDEN_STYLE_RE =
  /(?:url\s*\(|@import|!important|javascript\s*:|expression\s*\(|behavior\s*:|-moz-binding|var\s*\(|\\|["'<>]|\/\*)/i;
const FORBIDDEN_STYLE_WORD_RE =
  /\b(?:position|z-index|float|transform|filter|clip-path|background-image|content|behavior|expression|-moz-binding)\b/i;

function filterStyle(rawStyle: string | undefined): string | null {
  if (rawStyle === undefined || rawStyle.length > MAX_STYLE_LENGTH) return null;
  const safe: string[] = [];
  for (const declaration of rawStyle.split(";")) {
    const trimmed = declaration.trim();
    if (trimmed === "") continue;
    if (FORBIDDEN_STYLE_RE.test(trimmed)) continue;
    const colon = trimmed.indexOf(":");
    if (colon <= 0) continue;
    const prop = trimmed.slice(0, colon).trim().toLowerCase();
    const value = trimmed.slice(colon + 1).trim().replace(/\s+/g, " ");
    const validate = STYLE_PROPERTY_VALIDATORS[prop];
    if (validate === undefined || value === "") continue;
    if (FORBIDDEN_STYLE_WORD_RE.test(value)) continue;
    if (validate(value)) {
      safe.push(`${prop}:${value}`);
    }
  }
  return safe.length > 0 ? safe.join(";") : null;
}

function hasForbiddenUrlChars(value: string): boolean {
  return CONTROL_OR_SPACE_RE.test(value) || BACKSLASH_RE.test(value);
}

function validHref(raw: string): string | null {
  if (raw === "" || hasForbiddenUrlChars(raw)) return null;
  if (/^https:\/\/[^\s/\\]+/i.test(raw)) return raw;
  if (/^(?:mailto|tel):[^\s]+$/i.test(raw)) return raw;
  if (/^#[^\s\\]*$/.test(raw)) return raw;
  if (/^\/(?!\/)[^\s\\]*$/.test(raw)) return raw;
  return null;
}

function validImgSrc(raw: string): string | null {
  if (raw === "" || hasForbiddenUrlChars(raw)) return null;
  if (/^https:\/\/[^\s/\\]+/i.test(raw)) return raw;
  if (/^\/(?!\/)[^\s\\]*$/.test(raw)) return raw;
  return null;
}

function transformAnchor(tagName: string, attribs: HtmlAttribs): HtmlTag {
  const next: HtmlAttribs = { ...attribs };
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
  if (next.src === undefined) {
    delete next.src;
  } else {
    const src = validImgSrc(next.src);
    if (src === null) delete next.src;
    else next.src = src;
  }
  if (next.alt === undefined) next.alt = "";
  for (const key of ["width", "height"] as const) {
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
    if (next[key] !== undefined && !SPAN_RE.test(next[key])) {
      delete next[key];
    }
  }
  if (tagName === "th") {
    if (next.scope !== undefined && !SCOPE_VALUES.has(next.scope)) {
      delete next.scope;
    }
  } else {
    delete next.scope;
  }
  return { tagName, attribs: next };
}

function transformOrderedList(tagName: string, attribs: HtmlAttribs): HtmlTag {
  const next: HtmlAttribs = { ...attribs };
  if (next.start !== undefined && !START_RE.test(next.start)) {
    delete next.start;
  }
  return { tagName, attribs: next };
}

function transformGlobal(tagName: string, attribs: HtmlAttribs): HtmlTag {
  const next: HtmlAttribs = { ...attribs };
  if (next.id !== undefined && !SEC_ID_RE.test(next.id)) {
    delete next.id;
  }
  const style = filterStyle(next.style);
  if (style === null) delete next.style;
  else next.style = style;
  return { tagName, attribs: next };
}

function sanitizeWithAllowlist(raw: string): string {
  const options: SanitizeOptions = {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: ALLOWED_ATTRIBUTES,
    allowedSchemes: ["https", "mailto", "tel"],
    allowedSchemesByTag: { img: ["https"] },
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
  if (Buffer.byteLength(raw, "utf8") > maxBytes) {
    return { ok: false, code: "CONTENT_HTML_TOO_LARGE" };
  }
  const html = sanitizeWithAllowlist(raw);
  const bytes = Buffer.byteLength(html, "utf8");
  if (bytes > maxBytes) {
    return { ok: false, code: "CONTENT_HTML_TOO_LARGE" };
  }
  const sha256 = createHash("sha256").update(html, "utf8").digest("hex");
  return { ok: true, html, bytes, sha256 };
}

export function sanitizePageHtml(raw: string): SanitizeResult {
  return sanitizeContentHtml(raw, { maxBytes: PAGE_HTML_MAX_BYTES });
}

export function sanitizeProductDescriptionHtml(raw: string): SanitizeResult {
  return sanitizeContentHtml(raw, { maxBytes: PRODUCT_DESCRIPTION_HTML_MAX_BYTES });
}
