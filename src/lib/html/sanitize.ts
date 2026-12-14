import "server-only";
import { createHash } from "node:crypto";
import sanitizeHtml from "sanitize-html";
import {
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
  delete next.style;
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
