import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { deriveActionText } from "../../src/lib/theme/derive-action-text.ts";
import {
  FONT_CSS_VAR,
  FONT_KEYS,
  THEME_COLOR_KEYS,
  THEME_DEFAULTS,
} from "../../src/lib/theme/tokens.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

test("B1: claves de color en orden fijo, fuentes cerradas y defaults literales", () => {
  assert.deepEqual([...THEME_COLOR_KEYS], [
    "brand",
    "bg",
    "surface",
    "text",
    "muted",
    "action",
    "success",
    "warning",
    "danger",
  ]);
  assert.deepEqual([...FONT_KEYS], ["sora", "inter", "manrope"]);
  assert.deepEqual(FONT_CSS_VAR, {
    sora: "--font-sora",
    inter: "--font-inter",
    manrope: "--font-manrope",
  });
  assert.deepEqual(THEME_DEFAULTS, {
    colors: {
      brand: "#000295",
      bg: "#0B0F19",
      surface: "#151c2b",
      text: "#FFFFFF",
      muted: "#94aeb8",
      action: "#2563EB",
      success: "#34d399",
      warning: "#fbbf24",
      danger: "#f87171",
    },
    fontKey: "sora",
  });
});

test("B1: módulos puros no importan server-only, pg ni APIs de Next", () => {
  for (const file of [
    "tokens.ts",
    "contrast.ts",
    "derive-action-text.ts",
    "validation.ts",
    "emission.ts",
  ]) {
    const source = readFileSync(join(root, "src/lib/theme", file), "utf8");
    assert.doesNotMatch(source, /from\s+["']server-only["']/, file);
    assert.doesNotMatch(source, /from\s+["']pg["']/, file);
    assert.doesNotMatch(source, /from\s+["']next\/(headers|server|cache)["']/, file);
  }
});

function readCssVars(block: string): Map<string, string> {
  const vars = new Map<string, string>();
  for (const match of block.matchAll(/--([a-z-]+)\s*:\s*([^;]+);/g)) {
    const name = match[1];
    const value = match[2];
    if (name !== undefined && value !== undefined) {
      vars.set(name, value.trim());
    }
  }
  return vars;
}

function collectAdminSources(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const absolute = join(dir, entry.name);
    if (entry.isDirectory()) collectAdminSources(absolute, acc);
    else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
      acc.push(absolute);
    }
  }
  return acc;
}

test("C4/AC-1: :root es la única fuente de los 9 colores, action-text y font-site", () => {
  const globals = readFileSync(join(root, "src/app/globals.css"), "utf8");
  const rootBlock = globals.match(/:root\s*\{([\s\S]*?)\}/)?.[1];
  assert.ok(rootBlock, "globals.css debe tener un bloque :root");

  const cssVars = readCssVars(rootBlock);
  for (const key of THEME_COLOR_KEYS) {
    assert.equal(
      cssVars.get(`color-${key}`)?.toLowerCase(),
      THEME_DEFAULTS.colors[key].toLowerCase(),
      `--color-${key} debe coincidir con THEME_DEFAULTS`,
    );
  }
  const expectedActionText = deriveActionText(THEME_DEFAULTS.colors);
  assert.ok(expectedActionText);
  assert.equal(cssVars.get("color-action-text"), expectedActionText);
  assert.equal(cssVars.get("font-site"), "var(--font-sora)");

  const themeBlock = globals.match(/@theme\s+inline\s*\{([\s\S]*?)\}/)?.[1];
  assert.ok(themeBlock, "globals.css debe tener @theme inline");
  const themeVars = readCssVars(themeBlock);
  assert.equal(themeVars.get("font-sans"), "var(--font-site)");
  assert.equal(themeVars.get("color-action-text"), "var(--color-action-text)");
  assert.ok(!themeBlock.includes("var(--font-sora)"), "font-sans no debe fijar Sora");
});

test("C4: features/admin no duplica hex de tokens (debe importar THEME_DEFAULTS/CSS vars)", () => {
  const forbidden = [
    ...THEME_COLOR_KEYS.map((key) => THEME_DEFAULTS.colors[key].toLowerCase()),
    deriveActionText(THEME_DEFAULTS.colors)?.toLowerCase() ?? "",
  ].filter((value) => value.length > 0);
  const adminFiles = collectAdminSources(join(root, "src/features/admin"));
  for (const file of adminFiles) {
    const source = readFileSync(file, "utf8").toLowerCase();
    for (const hex of forbidden) {
      assert.ok(!source.includes(hex), `${file} duplica el literal ${hex}`);
    }
  }
});
