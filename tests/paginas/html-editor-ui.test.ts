import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  escapeHtmlAttribute,
  imageMarkup,
  insertIntoValue,
  isHttpsImageUrl,
  toolbarMarkup,
} from "../../src/features/admin/lib/html-editor-insert.ts";

const EDITOR = readFileSync("src/features/admin/components/html-editor.tsx", "utf8");
const HELPER = readFileSync("src/features/admin/lib/html-editor-insert.ts", "utf8");

test("U-17 helper: escape de atributos e imagen con atributos seguros", () => {
  assert.equal(escapeHtmlAttribute(`a"b<c>&d`), "a&quot;b&lt;c&gt;&amp;d");
  assert.equal(
    imageMarkup("https://cdn.example.com/a.png?x=1&y=2", `alt "x" <img>`),
    `<img src="https://cdn.example.com/a.png?x=1&amp;y=2" alt="alt &quot;x&quot; &lt;img&gt;" loading="lazy" decoding="async">`,
  );
});

test("U-17 helper: URL https allow y http/data/javascript reject", () => {
  assert.equal(isHttpsImageUrl("https://cdn.example.com/img.webp"), true);
  assert.equal(isHttpsImageUrl("  https://cdn.example.com/x.png  "), true);
  assert.equal(isHttpsImageUrl("http://cdn.example.com/x.png"), false);
  assert.equal(isHttpsImageUrl("data:image/png;base64,AAAA"), false);
  assert.equal(isHttpsImageUrl("javascript:alert(1)"), false);
  assert.equal(isHttpsImageUrl("https://cdn.example.com/a b.png"), false);
  assert.equal(isHttpsImageUrl(""), false);
});

test("U-17 helper: inserción en selección y markup de toolbar", () => {
  const replaced = insertIntoValue("hola mundo", 5, 10, "<b>mundo</b>");
  assert.equal(replaced.value, "hola <b>mundo</b>");
  assert.equal(replaced.selectionStart, replaced.value.length);
  assert.equal(insertIntoValue("abc", 1, 1, "X").value, "aXbc");
  assert.equal(insertIntoValue("abc", -5, 99, "X").value, "X");
  assert.equal(toolbarMarkup("h2", "Título"), "<h2>Título</h2>");
  assert.equal(toolbarMarkup("p", "Texto"), "<p>Texto</p>");
  assert.equal(toolbarMarkup("b", "x"), "<b>x</b>");
  assert.equal(toolbarMarkup("i", "x"), "<i>x</i>");
  assert.match(toolbarMarkup("ul", "x"), /<ul>[\s\S]*<li>x<\/li>[\s\S]*<\/ul>/);
  assert.match(toolbarMarkup("ol", "x"), /<ol>[\s\S]*<li>x<\/li>[\s\S]*<\/ol>/);
  assert.match(toolbarMarkup("a", "x"), /<a href="https:\/\/">x<\/a>/);
  assert.match(toolbarMarkup("blockquote", "x"), /<blockquote>x<\/blockquote>/);
  assert.match(toolbarMarkup("code", "x"), /<pre><code>x<\/code><\/pre>/);
  assert.match(toolbarMarkup("table", "x"), /<table>[\s\S]*<thead>[\s\S]*<tbody>[\s\S]*<\/table>/);
  assert.equal(toolbarMarkup("hr", ""), "<hr>");
});

test("U-17 editor estático: textarea con label, toolbar type=button, file accept y sin secretos", () => {
  assert.match(EDITOR, /^"use client";/);
  assert.match(EDITOR, /<label htmlFor=\{fieldId\}/);
  assert.match(EDITOR, /<textarea[\s\S]*?id=\{fieldId\}/);
  assert.match(EDITOR, /type="button"/);
  assert.doesNotMatch(EDITOR, /<script/i);
  assert.doesNotMatch(EDITOR, /dangerouslySetInnerHTML/);
  assert.doesNotMatch(EDITOR, /server-only/);
  assert.doesNotMatch(EDITOR, /features\/admin\/data\//);
  assert.doesNotMatch(EDITOR, /CLOUDINARY_API_SECRET|apiSecret/);
  assert.doesNotMatch(HELPER, /CLOUDINARY_API_SECRET|apiSecret/);
  assert.doesNotMatch(EDITOR, /sanitizePageHtml|sanitize-html/);
  assert.match(EDITOR, /signContentImageUploadAction/);
  assert.match(EDITOR, /accept="image\/jpeg,image\/png,image\/webp,image\/avif"/);
  assert.match(EDITOR, /CLOUDINARY_IMAGE_MAX_BYTES/);
  assert.match(EDITOR, /IMAGE_UPLOAD_NOT_CONFIGURED/);
  assert.match(EDITOR, /IMAGE_TYPE_NOT_ALLOWED/);
  assert.match(EDITOR, /IMAGE_TOO_LARGE/);
  assert.match(EDITOR, /api\.cloudinary\.com\/v1_1\/\$\{encodeURIComponent\(signed\.cloudName\)\}\/image\/upload/);
  assert.match(EDITOR, /new TextEncoder\(\)\.encode\(value\)\.length/);
  assert.match(EDITOR, /maxBytes = PAGE_HTML_MAX_BYTES/);
  assert.match(EDITOR, /focus-visible:outline/);
  assert.match(EDITOR, /role="toolbar"/);
  assert.match(EDITOR, /Insertar URL https/);
  assert.match(EDITOR, /Insertar imagen/);
  assert.match(EDITOR, /aria-expanded=\{urlPanel\}/);
});
