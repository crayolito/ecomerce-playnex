/**
 * H5 — Asertos estructurales de la UI cliente `/admin/tema` (AC-TEMA-26/27/28).
 * Sin render JSX: verifica el contrato accesible y de aislamiento en el source.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { DEFAULT_ACTION_TEXT } from "../../src/lib/theme/emission.ts";
import { THEME_COLOR_KEYS, THEME_DEFAULTS } from "../../src/lib/theme/tokens.ts";

const COMPONENTS_DIR = new URL("../../src/features/admin/components/", import.meta.url);

const themeFiles = readdirSync(COMPONENTS_DIR)
  .filter((name) => name.startsWith("admin-theme-") && name.endsWith(".tsx"))
  .sort();

function readThemeFile(name: string): string {
  return readFileSync(join(COMPONENTS_DIR.pathname, name), "utf8");
}

const allThemeUi = themeFiles.map(readThemeFile).join("\n");

test("H5: existen vista, editor, preview, historial y diálogo", () => {
  for (const file of [
    "admin-theme-view.tsx",
    "admin-theme-editor.tsx",
    "admin-theme-preview.tsx",
    "admin-theme-history.tsx",
    "admin-theme-confirm-dialog.tsx",
  ]) {
    assert.ok(themeFiles.includes(file), `falta ${file}`);
  }
});

test("H5: labels reales, aria-describedby, role=alert y aria-live", () => {
  const editor = readThemeFile("admin-theme-editor.tsx");
  assert.match(editor, /<label htmlFor=\{inputId\}/);
  assert.match(editor, /<label htmlFor=\{fontId\}/);
  assert.match(editor, /<label htmlFor=\{actionTextId\}/);
  assert.match(editor, /aria-describedby=\{describedBy\}/);
  assert.match(editor, /aria-invalid=\{error \? true : undefined\}/);
  assert.match(editor, /role="alert"/);
  assert.match(editor, /type="color"/);
  assert.match(editor, /aria-label=\{`Selector visual para \$\{copy\.label\}`\}/);
  assert.match(editor, /readOnly/);
  assert.match(editor, /THEME_COLOR_KEYS\.map/);
  assert.match(editor, /FONT_KEYS\.map/);
  assert.doesNotMatch(editor, /placeholder=/);

  assert.match(allThemeUi, /aria-live="polite"/);
  assert.match(readThemeFile("admin-theme-view.tsx"), /role=\{feedback\?\.tone === "error" \? "alert" : undefined\}/);
});

test("H5: Publicar se deshabilita si hay error/contraste/sin cambios y usa la acción real", () => {
  const view = readThemeFile("admin-theme-view.tsx");
  assert.match(view, /disabled=\{!canPublish\}/);
  assert.match(view, /validation\.ok/);
  assert.match(view, /validation\.actionText !== null/);
  assert.match(view, /dirty/);
  assert.match(view, /publishSiteThemeAction/);
  assert.match(view, /expectedVersion: current\.version/);
  assert.match(view, /restoreSiteThemeAction/);
  assert.match(view, /resetSiteThemeAction/);
  assert.match(view, /THEME_CONFLICT/);
  assert.match(view, /Otra persona publicó una versión más reciente/);
  assert.match(view, /listSiteThemeVersionsAction\(\{ limit: 50 \}\)/);
  assert.match(view, /Restaurar versión anterior/);
  assert.match(view, /Restablecer al predeterminado/);
});

test("H5: preview scopeado con themeToCssVars y tabla 14+2 sin overlays globales", () => {
  const preview = readThemeFile("admin-theme-preview.tsx");
  assert.match(preview, /style=\{themeToCssVars\(theme, actionText\)\}/);
  assert.match(preview, /data-testid="admin-theme-preview"/);
  assert.match(preview, /<caption/);
  assert.match(preview, /<th scope="col"/);
  assert.match(preview, /contrast\.text\.map/);
  assert.match(preview, /contrast\.ui\.map/);
  assert.match(preview, /text-action-text/);
  for (const html of [preview, allThemeUi]) {
    assert.doesNotMatch(html, /documentElement/);
    assert.doesNotMatch(html, /dangerouslySetInnerHTML/);
    assert.doesNotMatch(html, /<style[\s>]/);
  }
  for (const source of themeFiles.map(readThemeFile)) {
    assert.doesNotMatch(source, /lib\/theme\/read/);
    assert.doesNotMatch(source, /server-only/);
    assert.doesNotMatch(source, /from "pg"/);
  }
});

test("H5: confirmaciones con dialog accesible y sin window.confirm", () => {
  const dialog = readThemeFile("admin-theme-confirm-dialog.tsx");
  assert.match(dialog, /role="dialog"/);
  assert.match(dialog, /aria-modal="true"/);
  assert.match(dialog, /aria-labelledby=\{titleId\}/);
  assert.match(dialog, /aria-describedby=\{descriptionId\}/);
  assert.match(dialog, /event\.key === "Escape"/);
  assert.match(dialog, /event\.key !== "Tab"/);
  assert.match(dialog, /FOCUSABLE_SELECTOR/);
  assert.doesNotMatch(allThemeUi, /window\.confirm/);
  assert.doesNotMatch(allThemeUi, /document\.body\.style/);
});

test("H5: módulos isomorfos y sin hex de THEME_DEFAULTS duplicados", () => {
  const view = readThemeFile("admin-theme-view.tsx");
  for (const token of [
    "validateThemeDraft",
    "deriveActionText",
    "evaluateContrast",
    "THEME_COLOR_KEYS",
  ]) {
    assert.match(view, new RegExp(token));
  }
  assert.match(readThemeFile("admin-theme-preview.tsx"), /themeToCssVars/);
  const data = readFileSync(join(COMPONENTS_DIR.pathname, "admin-theme-data.ts"), "utf8");
  const uiOnly = themeFiles.map(readThemeFile).join("\n");
  const defaults = [
    ...THEME_COLOR_KEYS.map((key) => THEME_DEFAULTS.colors[key]),
    DEFAULT_ACTION_TEXT,
  ];
  for (const hex of defaults) {
    assert.ok(!uiOnly.toLowerCase().includes(hex.toLowerCase()), `hex duplicado ${hex}`);
  }
  assert.doesNotMatch(data, /#[0-9a-fA-F]{6}/);
});
