import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("S4: /categoria/[slug] usa description en metadata y la muestra visible", () => {
  const page = readFileSync("src/app/(shop)/categoria/[slug]/page.tsx", "utf8");
  const listing = readFileSync(
    "src/features/category-listing/components/catalog-listing.tsx",
    "utf8",
  );

  assert.match(page, /export async function generateMetadata/);
  assert.match(page, /loadCategoryOrThrow\(slug\)/);
  assert.match(page, /category\.description \? \{ description: category\.description \} : \{\}/);
  assert.match(page, /CATEGORY_NOT_FOUND/);

  assert.match(listing, /data-testid="category-description"/);
  assert.match(listing, /loaded\?\.category\?\.description/);
});
