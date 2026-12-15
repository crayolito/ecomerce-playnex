import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildThemeStyle,
  DEFAULT_ACTION_TEXT,
  DEFAULT_SNAPSHOT,
  themeToCssVars,
} from "../../src/lib/theme/emission.ts";
import { THEME_DEFAULTS, type ThemeSnapshot } from "../../src/lib/theme/tokens.ts";

test("B5/AC-9: themeToCssVars emite exactamente 11 props", () => {
  const vars = themeToCssVars(THEME_DEFAULTS, DEFAULT_ACTION_TEXT);
  assert.deepEqual(Object.keys(vars).sort(), [
    "--color-action",
    "--color-action-text",
    "--color-bg",
    "--color-brand",
    "--color-danger",
    "--color-muted",
    "--color-success",
    "--color-surface",
    "--color-text",
    "--color-warning",
    "--font-site",
  ]);
  assert.equal(vars["--color-action"], "#2563EB");
  assert.equal(vars["--color-action-text"], "#2782f1");
  assert.equal(vars["--font-site"], "var(--font-sora)");

  const custom = themeToCssVars(
    {
      colors: {
        ...THEME_DEFAULTS.colors,
        brand: "#111111",
      },
      fontKey: "inter",
    },
    "#2782f1",
  );
  assert.equal(custom["--color-brand"], "#111111");
  assert.equal(custom["--font-site"], "var(--font-inter)");
});

test("B5/AC-10: buildThemeStyle null o inactivo => undefined; activo => mapa", () => {
  assert.equal(buildThemeStyle(null), undefined);
  const inactive: ThemeSnapshot = {
    theme: THEME_DEFAULTS,
    actionText: DEFAULT_ACTION_TEXT,
    version: 3,
    isActive: false,
  };
  assert.equal(buildThemeStyle(inactive), undefined);
  assert.deepEqual(
    buildThemeStyle(DEFAULT_SNAPSHOT),
    themeToCssVars(THEME_DEFAULTS, DEFAULT_ACTION_TEXT),
  );
});
