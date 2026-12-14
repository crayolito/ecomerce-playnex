import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToPlainText } from "../../src/lib/html/plain-text.ts";

test("quita tags y devuelve texto plano", () => {
  assert.equal(htmlToPlainText("<b>Hola</b>", 160), "Hola");
  assert.equal(htmlToPlainText("<p>Uno</p><p>Dos</p>", 160), "Uno Dos");
  assert.equal(htmlToPlainText("<p>Uno<br>Dos</p>", 160), "Uno Dos");
  assert.doesNotMatch(htmlToPlainText("<b>Hola</b>", 160), /<[^>]+>/);
});

test("decodifica entidades básicas y numéricas", () => {
  assert.equal(htmlToPlainText("A &amp; B", 160), "A & B");
  assert.equal(htmlToPlainText("it&#39;s", 160), "it's");
  assert.equal(htmlToPlainText("a&nbsp;b", 160), "a b");
  assert.equal(htmlToPlainText("&quot;x&quot;", 160), '"x"');
  assert.equal(htmlToPlainText("&#x41;&#66;", 160), "AB");
});

test("colapsa multilínea y whitespace, y hace trim", () => {
  assert.equal(htmlToPlainText("  <p>Hola</p>\n\n  <p>  mundo  </p>  ", 160), "Hola mundo");
  assert.equal(htmlToPlainText("<p>a</p>\t<p>b</p>", 160), "a b");
  assert.equal(htmlToPlainText("   ", 160), "");
  assert.equal(htmlToPlainText("", 160), "");
});

test("descarta contenido de script/style si se colara", () => {
  const plain = htmlToPlainText("<b>Hola</b><script>alert(1)</script><style>x{}</style>", 160);
  assert.equal(plain, "Hola");
});

test("trunca a 160 y 5000 sin partir pares surrogados", () => {
  const long = "a".repeat(6000);
  assert.equal(htmlToPlainText(long, 160).length, 160);
  assert.equal(htmlToPlainText(long, 5000).length, 5000);
  const emoji = "😀".repeat(10);
  const cut = htmlToPlainText(emoji, 3);
  assert.equal(Array.from(cut).length, 3);
  assert.equal(cut, "😀😀😀");
  assert.equal(htmlToPlainText(emoji, 0), "");
});
