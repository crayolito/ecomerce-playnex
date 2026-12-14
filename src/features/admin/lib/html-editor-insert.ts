export type EditorToolbarAction =
  | "h2"
  | "p"
  | "b"
  | "i"
  | "ul"
  | "ol"
  | "a"
  | "blockquote"
  | "code"
  | "table"
  | "hr";

/** Inserción sobre string crudo del textarea; el servidor sanitiza al guardar. */
export type InsertResult = {
  value: string;
  selectionStart: number;
  selectionEnd: number;
};

export function escapeHtmlAttribute(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Solo `https://` absoluto; rechaza http, data, javascript y texto con espacios. */
export function isHttpsImageUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!/^https:\/\//i.test(trimmed) || /\s/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

export function imageMarkup(url: string, alt = ""): string {
  const safeUrl = escapeHtmlAttribute(url);
  const safeAlt = escapeHtmlAttribute(alt);
  return `<img src="${safeUrl}" alt="${safeAlt}" loading="lazy" decoding="async">`;
}

export function toolbarMarkup(action: EditorToolbarAction, selected: string): string {
  const inner = selected;
  switch (action) {
    case "h2":
      return `<h2>${inner}</h2>`;
    case "p":
      return `<p>${inner}</p>`;
    case "b":
      return `<b>${inner}</b>`;
    case "i":
      return `<i>${inner}</i>`;
    case "ul":
      return `<ul>\n  <li>${inner}</li>\n</ul>`;
    case "ol":
      return `<ol>\n  <li>${inner}</li>\n</ol>`;
    case "a":
      return `<a href="https://">${inner}</a>`;
    case "blockquote":
      return `<blockquote>${inner}</blockquote>`;
    case "code":
      return `<pre><code>${inner}</code></pre>`;
    case "table":
      return `<table>\n  <thead><tr><th>Columna 1</th><th>Columna 2</th></tr></thead>\n  <tbody><tr><td>${inner}</td><td></td></tr></tbody>\n</table>`;
    case "hr":
      return "<hr>";
  }
}

export function insertIntoValue(
  value: string,
  start: number,
  end: number,
  markup: string,
): InsertResult {
  const safeStart = Math.max(0, Math.min(start, value.length));
  const safeEnd = Math.max(safeStart, Math.min(end, value.length));
  const next = value.slice(0, safeStart) + markup + value.slice(safeEnd);
  return {
    value: next,
    selectionStart: safeStart + markup.length,
    selectionEnd: safeStart + markup.length,
  };
}
