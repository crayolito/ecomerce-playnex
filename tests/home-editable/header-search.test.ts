import assert from "node:assert/strict";
import { test } from "node:test";
import {
  catalogSearchHref,
  HEADER_SEARCH_SUGGESTION_LIMIT,
  normalizeHeaderSearchTerm,
  parseSearchSuggestions,
  productDetailHref,
} from "../../src/features/shop-home/lib/search-suggestions.ts";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

test("normalizeHeaderSearchTerm: mínimo 2, colapsa espacios y acota a 80", () => {
  assert.equal(normalizeHeaderSearchTerm(""), null);
  assert.equal(normalizeHeaderSearchTerm(" a "), null);
  assert.equal(normalizeHeaderSearchTerm("gift"), "gift");
  assert.equal(normalizeHeaderSearchTerm("  gift   card "), "gift card");
  assert.equal(normalizeHeaderSearchTerm("x".repeat(120))?.length, 80);
});

test("catalogSearchHref y productDetailHref codifican el término/slug", () => {
  assert.equal(catalogSearchHref(""), "/catalogo");
  assert.equal(catalogSearchHref("gift card"), "/catalogo?q=gift%20card");
  assert.equal(catalogSearchHref("  "), "/catalogo");
  assert.equal(productDetailHref("gift-card-xbox"), "/productos/gift-card-xbox");
  assert.equal(productDetailHref("a b"), "/productos/a%20b");
});

test("parseSearchSuggestions: defensivo, solo forma esperada y tope 5", () => {
  assert.deepEqual(parseSearchSuggestions(null), []);
  assert.deepEqual(parseSearchSuggestions({ data: {} }), []);
  assert.deepEqual(parseSearchSuggestions({ data: { items: "no-array" } }), []);
  const valid = (id: string) => ({
    id,
    slug: `slug-${id}`,
    name: `Producto ${id}`,
    categoryName: null,
    imageSrc: "/x.jpg",
    imageAlt: `Producto ${id}`,
    isAvailable: true,
  });
  const items = Array.from({ length: 8 }, (_, i) => valid(String(i)));
  const parsed = parseSearchSuggestions({ data: { items: [null, { id: 5 }, ...items] } });
  assert.equal(parsed.length, HEADER_SEARCH_SUGGESTION_LIMIT);
  assert.deepEqual(parsed.map((item) => item.id), ["0", "1", "2", "3", "4"]);
});

test("StoreHeader consume /api/catalog/search, Enter va al catálogo y escape cierra", () => {
  const source = readFileSync(
    resolve(process.cwd(), "src/features/shop-home/components/store-header.tsx"),
    "utf8",
  );
  for (const snippet of [
    "/api/catalog/search?q=",
    "catalogSearchHref(",
    "productDetailHref(",
    "parseSearchSuggestions(",
    "aria-autocomplete=\"list\"",
    "header-search-suggestions",
    "header-search-see-all",
    'event.key === "Escape"',
    "submitSearch",
  ]) {
    assert.ok(source.includes(snippet), `falta ${snippet}`);
  }
  assert.equal(source.includes("data/shop-home"), false);
});
