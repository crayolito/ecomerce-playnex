import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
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
