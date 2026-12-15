import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const readSource = readFileSync(join(root, "src/lib/theme/read.ts"), "utf8");
const tagSource = readFileSync(join(root, "src/lib/theme/cache-tag.ts"), "utf8");

function collectSources(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const absolute = join(dir, entry.name);
    if (entry.isDirectory()) collectSources(absolute, acc);
    else if (/\.(ts|tsx)$/.test(entry.name)) acc.push(absolute);
  }
  return acc;
}

test("C5: SITE_THEME_TAG es literal único en todo src", () => {
  assert.ok(tagSource.includes('export const SITE_THEME_TAG = "site:theme";'));
  const occurrences: string[] = [];
  for (const file of collectSources(join(root, "src"))) {
    const source = readFileSync(file, "utf8");
    if (source.includes('"site:theme"') || source.includes("'site:theme'")) {
      occurrences.push(file);
    }
  }
  assert.deepEqual(
    occurrences.map((file) => file.slice(root.length + 1)),
    ["src/lib/theme/cache-tag.ts"],
  );
});

test("C5: unstable_cache usa clave, tag y revalidate:false; el catch queda fuera", () => {
  assert.match(readSource, /import\s+\{\s*SITE_THEME_TAG\s*\}\s+from\s+"\.\/cache-tag"/);
  assert.match(
    readSource,
    /unstable_cache\(\s*async\s*\(\)\s*=>\s*readThemeRow\(getPool\(\)\)\s*,\s*\["site-theme"\]\s*,\s*\{\s*tags:\s*\[SITE_THEME_TAG\]\s*,\s*revalidate:\s*false,?\s*\}\s*,?\s*\)/,
  );

  const cachePos = readSource.indexOf("unstable_cache(");
  const tryPos = readSource.indexOf("try {");
  const catchPos = readSource.indexOf("catch (error)");
  assert.ok(cachePos >= 0, "debe existir unstable_cache");
  assert.ok(tryPos > cachePos, "try debe estar después del callback cacheado");
  assert.ok(catchPos > tryPos, "catch debe seguir al try");
  assert.ok(
    !readSource.slice(cachePos, tryPos).includes("try"),
    "el callback cacheado no debe atrapar el error (no cachear fallos)",
  );
});

test("C5: lector y tag son server-only; el lector nunca importa 'use server'", () => {
  assert.match(readSource, /^import "server-only";/);
  assert.match(tagSource, /^import "server-only";/);
  assert.ok(!readSource.includes('"use server"'));
  assert.match(readSource, /return null;/);
});
