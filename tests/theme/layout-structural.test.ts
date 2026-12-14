import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const layout = readFileSync(join(root, "src/app/layout.tsx"), "utf8");

test("C4/AC-8: layout async lee getActiveThemeSafe y emite estilo en <html>", () => {
  assert.match(layout, /export default async function RootLayout/);
  assert.match(layout, /await getActiveThemeSafe\(\)/);
  assert.match(layout, /style=\{buildThemeStyle\(snapshot\)\}/);
  assert.match(layout, /<html[\s\S]*lang="es"[\s\S]*style=\{buildThemeStyle\(snapshot\)\}/);
});

test("C4/AC-8: sin <style>, sin HTML crudo y sin literal de color en layout", () => {
  assert.ok(!layout.includes("<style"));
  assert.ok(!layout.includes("dangerouslySetInnerHTML"));
  assert.ok(!/themeColor:\s*["']#/.test(layout));
  assert.ok(!layout.includes("#0B0F19"));
  assert.ok(!layout.includes("export const viewport"));
});

test("C4/AC-8: generateViewport deriva themeColor del bg activo con fallback a default", () => {
  assert.match(layout, /export async function generateViewport\(\): Promise<Viewport>/);
  assert.match(layout, /await getActiveThemeSafe\(\)/);
  assert.match(
    layout,
    /themeColor:\s*snapshot\?\.theme\.colors\.bg\s*\?\?\s*THEME_DEFAULTS\.colors\.bg/,
  );
});

test("C4/AC-8: lee el tema sin cookies/headers/searchParams y con las 3 variables de fuente", () => {
  assert.doesNotMatch(layout, /\bcookies\s*\(/);
  assert.doesNotMatch(layout, /\bheaders\s*\(/);
  assert.ok(!layout.includes("searchParams"));
  assert.match(
    layout,
    /className=\{`\$\{sora\.variable\} \$\{inter\.variable\} \$\{manrope\.variable\} h-full antialiased`\}/,
  );
});
