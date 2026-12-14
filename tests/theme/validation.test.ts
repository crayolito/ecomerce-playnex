import assert from "node:assert/strict";
import { test } from "node:test";
import {
  colorHexSchema,
  normalizeHex,
  themeSchema,
  validateThemeDraft,
} from "../../src/lib/theme/validation.ts";
import { THEME_DEFAULTS } from "../../src/lib/theme/tokens.ts";

test("B4: normalizeHex trim+lowercase y rechaza el catálogo inválido", () => {
  assert.equal(normalizeHex(" #AaBbCc "), "#aabbcc");
  assert.equal(normalizeHex("#000295"), "#000295");
  for (const invalid of [
    "#abc",
    "#aabbccdd",
    "aabbcc",
    "rgb(0,0,0)",
    "hsl(0 0% 0%)",
    "red",
    "",
    "   ",
    "#000295;background:url(//evil)",
    "#000}</style><script>alert(1)</script>",
    "url(javascript:alert(1))",
    "expression(alert(1))",
    123,
    null,
  ]) {
    assert.equal(normalizeHex(invalid), null, `debe rechazar ${String(invalid)}`);
  }
  assert.equal(colorHexSchema.safeParse("#AABBCC").success, true);
  assert.equal(colorHexSchema.safeParse("#abc").success, false);
});

test("B4: themeSchema estricto — 9 claves exactas, fontKey case-sensitive, sin extras", () => {
  assert.equal(themeSchema.safeParse(THEME_DEFAULTS).success, true);
  const { danger: _danger, ...missingDanger } = THEME_DEFAULTS.colors;
  assert.equal(
    themeSchema.safeParse({ colors: missingDanger, fontKey: "sora" }).success,
    false,
  );
  assert.equal(
    themeSchema.safeParse({
      colors: { ...THEME_DEFAULTS.colors, elevation: "#000000" },
      fontKey: "sora",
    }).success,
    false,
  );
  for (const fontKey of ["Sora", "roboto", "inter, serif", "var(--x)", ""]) {
    assert.equal(
      themeSchema.safeParse({ colors: THEME_DEFAULTS.colors, fontKey }).success,
      false,
      fontKey,
    );
  }
  for (const extra of [
    { fontUrl: "https://evil.test/f.woff2" },
    { fontCss: "@import url(//evil)" },
    { css: "body{display:none}" },
    { html: "<script>" },
    { style: "x" },
    { innerHTML: "x" },
    { isActive: true },
    { version: 99 },
  ]) {
    assert.equal(
      themeSchema.safeParse({ ...THEME_DEFAULTS, ...extra }).success,
      false,
      JSON.stringify(extra),
    );
  }
});

test("B4/AC-7: validateThemeDraft normaliza y aprueba el default (14/14 + 2/2)", () => {
  const result = validateThemeDraft(THEME_DEFAULTS);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.actionText, "#2782f1");
  assert.equal(result.theme.fontKey, "sora");
  assert.equal(result.theme.colors.bg, "#0b0f19");
  assert.equal(result.theme.colors.text, "#ffffff");
  assert.deepEqual(result.failures, {});
});

test("B4/AC-3: hex inválido devuelve fallo por token y theme null", () => {
  const invalid = {
    colors: { ...THEME_DEFAULTS.colors, brand: "#FFF" },
    fontKey: "sora",
  };
  const result = validateThemeDraft(invalid);
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.theme, null);
  assert.equal(result.actionText, null);
  assert.ok(result.failures.brand);
  assert.ok(result.failures.brand.length > 0);

  const extra = validateThemeDraft({
    colors: THEME_DEFAULTS.colors,
    fontKey: "sora",
    fontUrl: "https://evil.test",
  });
  assert.equal(extra.ok, false);
  if (!extra.ok) assert.equal(extra.theme, null);
});

test("B4/AC-6: contraste fallido devuelve TODOS los pares y conserva theme/actionText", () => {
  const result = validateThemeDraft({
    colors: {
      ...THEME_DEFAULTS.colors,
      success: "#101010",
      warning: "#101010",
      danger: "#101010",
    },
    fontKey: "sora",
  });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.ok(result.theme);
  assert.equal(result.actionText, "#2782f1");
  for (const pair of [
    "success/bg",
    "success/surface",
    "warning/bg",
    "warning/surface",
    "danger/bg",
    "danger/surface",
  ]) {
    assert.deepEqual(result.failures[pair], ["CONTRAST"], pair);
  }
});

test("B4/AC-4: inyección CSS/HTML rechazada con theme null y sin escritura", () => {
  for (const payload of [
    "#000295;background:url(//evil)",
    "#000}</style><script>alert(1)</script>",
    "url(javascript:alert(1))",
    "expression(alert(1))",
  ]) {
    const result = validateThemeDraft({
      colors: { ...THEME_DEFAULTS.colors, brand: payload },
      fontKey: "sora",
    });
    assert.equal(result.ok, false, payload);
    if (!result.ok) {
      assert.equal(result.theme, null);
      assert.ok(result.failures.brand);
    }
  }
});

test("B4/AC-5: deriveActionText null se reporta como fallo de ambos action-text", () => {
  const result = validateThemeDraft({
    colors: {
      ...THEME_DEFAULTS.colors,
      bg: "#595959",
      surface: "#808080",
    },
    fontKey: "sora",
  });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.actionText, null);
  assert.deepEqual(result.failures["action-text/bg"], ["CONTRAST"]);
  assert.deepEqual(result.failures["action-text/surface"], ["CONTRAST"]);
});
