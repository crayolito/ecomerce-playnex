import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import {
  sanitizeContentHtml,
  sanitizePageHtml,
  sanitizeProductDescriptionHtml,
} from "../../src/lib/html/sanitize.ts";
import {
  PAGE_HTML_MAX_BYTES,
  PRODUCT_DESCRIPTION_HTML_MAX_BYTES,
} from "../../src/lib/html/constants.ts";

function okHtml(raw: string): string {
  const result = sanitizePageHtml(raw);
  assert.equal(result.ok, true, `se esperaba ok: ${raw.slice(0, 80)}`);
  return result.ok ? result.html : "";
}

test("tags peligrosos se descartan con su contenido", () => {
  const cases: ReadonlyArray<[string, string]> = [
    ["<script>alert(1)</script>", "alert(1)"],
    ["<style>body{display:none}</style>", "body"],
    ["<iframe src=\"https://evil\"></iframe>", "iframe"],
    ["<object data=\"x\">x</object>", "object"],
    ["<embed src=\"x\">", "embed"],
    ["<form action=\"//evil\"><input></form>", "form"],
    ["<svg><script>alert(1)</script></svg>", "svg"],
    ["<math><mtext><script>alert(1)</script></mtext></math>", "math"],
    ["<noscript><p title=\"</noscript><img src=x onerror=alert(1)>\">", "noscript"],
    ["<template><script>alert(1)</script></template>", "template"],
    ["<video src=\"x\"><source src=\"y\"></video>", "video"],
    ["<canvas>alert(1)</canvas>", "canvas"],
    ["<applet code=x>alert</applet>", "applet"],
  ];
  for (const [raw, hidden] of cases) {
    const html = okHtml(raw);
    assert.doesNotMatch(html, new RegExp(`<${hidden}`, "i"), raw);
    assert.doesNotMatch(html, /alert\(1\)/, raw);
  }
});

test("atributos on*, srcdoc, form* y class/data/aria se descartan", () => {
  const html = okHtml(
    '<p onclick="alert(1)" class="x" data-x="1" aria-label="x" srcdoc="x" formaction="/x">hola</p>',
  );
  assert.equal(html, "<p>hola</p>");
  const img = okHtml('<img src="https://cdn.example/x.png" onerror="alert(1)">');
  assert.doesNotMatch(img, /onerror/i);
});

test("h1 se degrada a h2 y los tags desconocidos se quitan dejando el texto", () => {
  assert.equal(okHtml("<h1>Título</h1>"), "<h2>Título</h2>");
  assert.equal(okHtml("<main><p>hola</p></main>"), "<p>hola</p>");
  assert.equal(okHtml("<custom>texto</custom>"), "texto");
});

test("button fuerza type=button y descarta atributos peligrosos", () => {
  assert.equal(
    okHtml('<button type="submit" name="x" value="y" onclick="alert(1)">Go</button>'),
    '<button type="button">Go</button>',
  );
});

test("id solo acepta sec-<slug> seguro", () => {
  assert.equal(okHtml('<p id="sec-intro">x</p>'), '<p id="sec-intro">x</p>');
  for (const bad of ["intro", "sec-", "sec-MAYUS", "sec-a_b", "sec-a b", "xsec-a"]) {
    assert.equal(okHtml(`<p id="${bad}">x</p>`), "<p>x</p>", bad);
  }
});

test("href allowlist: https/mailto/tel/#// pasan; esquemas y formas peligrosas se eliminan", () => {
  const allowed = [
    "https://playnexstore.com/pagina",
    "HTTPS://playnexstore.com/x",
    "mailto:hola@playnexstore.com",
    "tel:+59170000000",
    "#seccion",
    "/productos/x",
  ];
  for (const href of allowed) {
    assert.equal(okHtml(`<a href="${href}">x</a>`), `<a href="${href}">x</a>`, href);
  }
  const rejected = [
    "http://playnexstore.com/x",
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "data:text/html;base64,PHNjcmlwdD4=",
    "vbscript:msgbox(1)",
    "blob:https://x/y",
    "file:///etc/passwd",
    "//evil.com/x",
    "/\\evil.com/x",
    "https://x.com/a b",
    "https://x.com/a\\b",
    "https://x.com/\u0000",
    "java&#115;cript:alert(1)",
    "javascript&colon;alert(1)",
    "&#106;avascript:alert(1)",
    "https://",
  ];
  for (const href of rejected) {
    const html = okHtml(`<a href="${href}">x</a>`);
    assert.doesNotMatch(html, /href=/i, `${href} → ${html}`);
    assert.match(html, /^<a>x<\/a>$/);
  }
});

test("a target=_blank fuerza rel=noopener noreferrer y otros target se eliminan", () => {
  assert.equal(
    okHtml('<a href="https://x.com" target="_blank" rel="opener">x</a>'),
    '<a href="https://x.com" target="_blank" rel="noopener noreferrer">x</a>',
  );
  assert.equal(
    okHtml('<a href="/x" target="_self" rel="noopener">x</a>'),
    '<a href="/x">x</a>',
  );
  assert.equal(
    okHtml('<a href="/x" rel="nofollow">x</a>'),
    '<a href="/x">x</a>',
  );
});

test("img: solo https o /; alt por defecto vacío; loading/decoding forzados; inválida se elimina", () => {
  assert.equal(
    okHtml('<img src="https://cdn.example/a.png" width="200" height="100">'),
    '<img src="https://cdn.example/a.png" width="200" height="100" alt="" loading="lazy" decoding="async" />',
  );
  assert.equal(
    okHtml('<img src="/local.png" alt="Logo" loading="eager" decoding="sync">'),
    '<img src="/local.png" alt="Logo" loading="lazy" decoding="async" />',
  );
  const badSources = [
    "http://cdn.example/a.png",
    "data:image/svg+xml,...",
    "javascript:alert(1)",
    "//cdn.example/a.png",
    "/\\evil.com/a.png",
    "https://",
    "https://x.com/a b",
    "ftp://x.com/a.png",
  ];
  for (const src of badSources) {
    assert.equal(okHtml(`<img src="${src}" alt="x">`), "", src);
  }
  assert.equal(okHtml("<img>"), "");
  assert.equal(
    okHtml('<img src="/a.png" width="12345" height="0" alt="x">'),
    '<img src="/a.png" alt="x" loading="lazy" decoding="async" />',
  );
});

test("tablas, listas ordenadas y scope validan sus atributos", () => {
  assert.equal(
    okHtml('<table><tr><th scope="col" colspan="2" rowspan="101">A</th><td colspan="100" scope="row">B</td></tr></table>'),
    '<table><tr><th scope="col" colspan="2">A</th><td colspan="100">B</td></tr></table>',
  );
  assert.equal(
    okHtml('<ol start="3" type="a"><li>x</li></ol>'),
    '<ol start="3"><li>x</li></ol>',
  );
  assert.equal(okHtml('<ol start="0"><li>x</li></ol>'), "<ol><li>x</li></ol>");
  assert.equal(
    okHtml('<table><tr><th scope="bad">A</th></tr></table>'),
    "<table><tr><th>A</th></tr></table>",
  );
});

test("comentarios y doctype desaparecen; entidades seguras se conservan", () => {
  assert.equal(okHtml("<!-- comentario --><p>Hola &amp; chau</p>"), "<p>Hola &amp; chau</p>");
  assert.equal(okHtml("<!doctype html><p>x</p>"), "<p>x</p>");
});

test("límites exactos por bytes UTF-8 en entrada y salida", () => {
  const exact = `<p>${"a".repeat(PAGE_HTML_MAX_BYTES - 7)}</p>`;
  assert.equal(Buffer.byteLength(exact, "utf8"), PAGE_HTML_MAX_BYTES);
  const ok = sanitizePageHtml(exact);
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.bytes, PAGE_HTML_MAX_BYTES);
    assert.equal(ok.sha256, createHash("sha256").update(ok.html, "utf8").digest("hex"));
  }

  const tooLarge = `<p>${"a".repeat(PAGE_HTML_MAX_BYTES - 6)}</p>`;
  assert.equal(Buffer.byteLength(tooLarge, "utf8"), PAGE_HTML_MAX_BYTES + 1);
  assert.deepEqual(sanitizePageHtml(tooLarge), {
    ok: false,
    code: "CONTENT_HTML_TOO_LARGE",
  });

  const descExact = `<b>${"b".repeat(PRODUCT_DESCRIPTION_HTML_MAX_BYTES - 7)}</b>`;
  const descOk = sanitizeProductDescriptionHtml(descExact);
  assert.equal(descOk.ok, true);
  if (descOk.ok) assert.equal(descOk.bytes, PRODUCT_DESCRIPTION_HTML_MAX_BYTES);

  const descOver = `<b>${"b".repeat(PRODUCT_DESCRIPTION_HTML_MAX_BYTES - 6)}</b>`;
  assert.deepEqual(sanitizeProductDescriptionHtml(descOver), {
    ok: false,
    code: "CONTENT_HTML_TOO_LARGE",
  });
});

test("límite también se valida sobre la salida (expansión de markup)", () => {
  const maxBytes = 60;
  const raw = '<img src="/a.png">'.repeat(3);
  assert.ok(Buffer.byteLength(raw, "utf8") <= maxBytes);
  const result = sanitizeContentHtml(raw, { maxBytes });
  assert.equal(result.ok, false);
  assert.equal(result.code, "CONTENT_HTML_TOO_LARGE");
});

test("bytes y sha256 corresponden a la salida sanitizada", () => {
  const result = sanitizePageHtml("<p>hola</p>");
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.html, "<p>hola</p>");
  assert.equal(result.bytes, 11);
  assert.equal(result.sha256, createHash("sha256").update("<p>hola</p>").digest("hex"));
});
