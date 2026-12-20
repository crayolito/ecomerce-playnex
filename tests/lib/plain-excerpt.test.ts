/**
 * Saneado de extractos de descripción para cards: HTML embebido (proveedores
 * como Steam/Vemper) y entidades se convierten en texto plano; un extracto
 * nunca muestra tags rotos ni `<section class=...`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { plainExcerpt } from "../../src/lib/html/plain-text.ts";

test("plainExcerpt quita tags/entidades y colapsa whitespace de extractos crudos", () => {
  assert.equal(
    plainExcerpt('<section class="descripcion-steam">Recarga <b>instantánea</b> &amp; segura</section>', 160),
    "Recarga instantánea & segura",
  );
  assert.equal(plainExcerpt("<p>Uno</p>\n<p>Dos</p>", 160), "Uno Dos");
  assert.equal(plainExcerpt("A&lt;br&gt;B", 160), "A B");
  assert.equal(plainExcerpt("<script>alert(1)</script>Texto", 160), "Texto");
});

test("plainExcerpt trunca a la longitud pedida y agrega elipsis solo si recorta", () => {
  const long = "a".repeat(200);
  assert.equal(plainExcerpt(long, 160), `${"a".repeat(160)}…`);
  assert.equal(plainExcerpt("corto", 160), "corto");
  assert.equal(plainExcerpt("   ", 160), null);
  assert.equal(plainExcerpt(null, 160), null);
});

test("plainExcerpt escapa HTML residual que parezca tag", () => {
  const out = plainExcerpt("1 < 2 y 3 > 2", 160);
  assert.equal(out, "1 < 2 y 3 > 2");
});
