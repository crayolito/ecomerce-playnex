import assert from "node:assert/strict";
import { test } from "node:test";
import { contrastRatio, ratio2 } from "../../src/lib/theme/contrast.ts";
import { deriveActionText } from "../../src/lib/theme/derive-action-text.ts";
import { THEME_DEFAULTS } from "../../src/lib/theme/tokens.ts";

test("B3: default deriva #2782f1 con ratios crudos 5.0607 / 4.5013", () => {
  const actionText = deriveActionText(THEME_DEFAULTS.colors);
  assert.equal(actionText, "#2782f1");
  assert.ok(actionText);
  const bgRatio = contrastRatio(actionText, THEME_DEFAULTS.colors.bg);
  const surfaceRatio = contrastRatio(actionText, THEME_DEFAULTS.colors.surface);
  assert.ok(bgRatio >= 4.5, `action-text/bg crudo ${bgRatio}`);
  assert.ok(surfaceRatio >= 4.5, `action-text/surface crudo ${surfaceRatio}`);
  assert.ok(Math.abs(bgRatio - 5.0607) < 0.001, `bg crudo=${bgRatio}`);
  assert.ok(Math.abs(surfaceRatio - 4.5013) < 0.001, `surface crudo=${surfaceRatio}`);
  assert.equal(ratio2(bgRatio), 5.06);
  assert.equal(ratio2(surfaceRatio), 4.5);
});

test("B3: si action ya cumple ambos pares devuelve action", () => {
  const colors = {
    ...THEME_DEFAULTS.colors,
    bg: "#ffffff",
    surface: "#f5f5f5",
    action: "#000000",
    text: "#111111",
  };
  assert.equal(deriveActionText(colors), "#000000");
});

test("B3: fondos claros y mixtos — candidato cumple crudo >=4.5 y es determinista", () => {
  const light = {
    ...THEME_DEFAULTS.colors,
    bg: "#ffffff",
    surface: "#e5e7eb",
    action: "#60a5fa",
    text: "#111827",
  };
  const mixed = {
    ...THEME_DEFAULTS.colors,
    bg: "#ffffff",
    surface: "#000000",
    action: "#60a5fa",
    text: "#000000",
  };
  for (const colors of [light, mixed]) {
    const first = deriveActionText(colors);
    const second = deriveActionText(colors);
    assert.equal(first, second);
    assert.ok(first, "debe existir candidato");
    assert.ok(contrastRatio(first, colors.bg) >= 4.5);
    assert.ok(contrastRatio(first, colors.surface) >= 4.5);
    assert.match(first, /^#[0-9a-f]{6}$/);
    assert.equal(first, first.toLowerCase());
  }
});

test("B3: sin candidato posible devuelve null", () => {
  const incompatible = {
    ...THEME_DEFAULTS.colors,
    bg: "#595959",
    surface: "#808080",
    action: "#2563eb",
  };
  assert.equal(deriveActionText(incompatible), null);
});

test("B3: normaliza a minúsculas y no muta la entrada", () => {
  const colors = { ...THEME_DEFAULTS.colors, action: "#2563EB" };
  const snapshot = JSON.stringify(colors);
  const result = deriveActionText(colors);
  assert.equal(result, "#2782f1");
  assert.equal(JSON.stringify(colors), snapshot);
});
