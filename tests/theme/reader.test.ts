import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { deriveActionText } from "../../src/lib/theme/derive-action-text.ts";
import {
  getActiveThemeSafe,
  toThemeSnapshot,
  type SiteThemeRow,
} from "../../src/lib/theme/read.ts";
import { THEME_DEFAULTS, type ThemeSnapshot } from "../../src/lib/theme/tokens.ts";

type LogCall = {
  level: string;
  event: string;
  fields: Record<string, string | number | boolean | null | undefined>;
};

function recordingLogger() {
  const calls: LogCall[] = [];
  const logger = (
    level: "info" | "warn" | "error",
    event: string,
    fields: Record<string, string | number | boolean | null | undefined> = {},
  ): void => {
    calls.push({ level, event, fields });
  };
  return { calls, logger };
}

function validRow(overrides: Partial<SiteThemeRow> = {}): SiteThemeRow {
  return {
    color_brand: THEME_DEFAULTS.colors.brand,
    color_bg: THEME_DEFAULTS.colors.bg,
    color_surface: THEME_DEFAULTS.colors.surface,
    color_text: THEME_DEFAULTS.colors.text,
    color_muted: THEME_DEFAULTS.colors.muted,
    color_action: THEME_DEFAULTS.colors.action,
    color_success: THEME_DEFAULTS.colors.success,
    color_warning: THEME_DEFAULTS.colors.warning,
    color_danger: THEME_DEFAULTS.colors.danger,
    font_key: THEME_DEFAULTS.fontKey,
    is_active: true,
    version: 7,
    ...overrides,
  };
}

test("C5: fila válida → snapshot normalizado con actionText derivado", () => {
  const { calls, logger } = recordingLogger();
  const snapshot = toThemeSnapshot(validRow(), logger);
  assert.ok(snapshot);
  assert.equal(snapshot.version, 7);
  assert.equal(snapshot.isActive, true);
  assert.equal(snapshot.theme.fontKey, "sora");
  assert.equal(snapshot.theme.colors.action, "#2563eb");
  assert.equal(snapshot.actionText, deriveActionText(THEME_DEFAULTS.colors));
  assert.equal(calls.length, 0);
});

test("C5: fila ausente, hex corrupto o contraste inválido → null + log sin valores", () => {
  const absent = recordingLogger();
  assert.equal(toThemeSnapshot(undefined, absent.logger), null);
  assert.equal(absent.calls.length, 0);

  const corrupt = recordingLogger();
  assert.equal(
    toThemeSnapshot(validRow({ color_brand: "#zzzzzz" }), corrupt.logger),
    null,
  );
  assert.equal(corrupt.calls.length, 1);
  assert.equal(corrupt.calls[0]?.level, "warn");
  assert.equal(corrupt.calls[0]?.event, "site_theme.read.invalid");
  assert.ok(!JSON.stringify(corrupt.calls[0]?.fields).includes("#"));

  const lowContrast = recordingLogger();
  assert.equal(
    toThemeSnapshot(
      validRow({
        color_bg: "#111111",
        color_surface: "#111111",
        color_text: "#222222",
      }),
      lowContrast.logger,
    ),
    null,
  );
  assert.equal(lowContrast.calls.length, 1);
  assert.equal(lowContrast.calls[0]?.event, "site_theme.read.invalid");
  assert.ok(!JSON.stringify(lowContrast.calls[0]?.fields).includes("#"));
});

test("C5: fila inactiva o versión inválida → null + log", () => {
  const inactive = recordingLogger();
  assert.equal(
    toThemeSnapshot(validRow({ is_active: false }), inactive.logger),
    null,
  );
  assert.equal(inactive.calls[0]?.event, "site_theme.read.invalid");
  assert.equal(inactive.calls[0]?.fields.version, 7);

  const badVersion = recordingLogger();
  assert.equal(
    toThemeSnapshot(validRow({ version: 0 }), badVersion.logger),
    null,
  );
  assert.equal(badVersion.calls[0]?.event, "site_theme.read.invalid");
});

test("C5/AC-16: getActiveThemeSafe resuelve sin loguear", async () => {
  const { calls, logger } = recordingLogger();
  const snapshot = toThemeSnapshot(validRow());
  assert.ok(snapshot);
  const result = await getActiveThemeSafe({
    read: async () => snapshot,
    logger,
  });
  assert.deepEqual(result, snapshot);
  assert.equal(calls.length, 0);
});

test("C5/AC-16: dos fallos ⇒ dos lecturas, dos logs y default (null) sin cachear el error", async () => {
  const { calls, logger } = recordingLogger();
  let reads = 0;
  const failingRead = async (): Promise<ThemeSnapshot | null> => {
    reads += 1;
    throw new Error("db down");
  };

  assert.equal(await getActiveThemeSafe({ read: failingRead, logger }), null);
  assert.equal(await getActiveThemeSafe({ read: failingRead, logger }), null);

  assert.equal(reads, 2);
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.level, "error");
    assert.equal(call.event, "site_theme.read.failed");
    assert.equal(typeof call.fields.correlationId, "string");
    assert.ok(String(call.fields.correlationId).length > 0);
  }
  assert.notEqual(calls[0]?.fields.correlationId, calls[1]?.fields.correlationId);
});

const SRC_DIR = new URL("../../src/", import.meta.url);
const ACTIONS_FILE = new URL("features/admin/actions/theme.ts", SRC_DIR);
const APPLICATION_FILE = new URL("features/admin/application/theme.ts", SRC_DIR);
const DATA_FILE = new URL("features/admin/data/theme.ts", SRC_DIR);
const LAYOUT_FILE = new URL("app/layout.tsx", SRC_DIR);

function readSource(url: URL): string {
  return readFileSync(url, "utf8");
}

function exportedAsyncFunctionBlock(source: string, name: string): string {
  const start = source.indexOf(`export async function ${name}`);
  assert.ok(start >= 0, `falta ${name}`);
  const next = source.indexOf("\nexport ", start + 1);
  return source.slice(start, next < 0 ? undefined : next);
}

function listFilesRecursive(dir: URL, suffix = ".ts"): URL[] {
  const out: URL[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const child = new URL(entry.name, dir);
    if (entry.isDirectory()) out.push(...listFilesRecursive(new URL(`${entry.name}/`, dir), suffix));
    else if (entry.name.endsWith(suffix) || entry.name.endsWith(".tsx")) out.push(child);
  }
  return out;
}

test("F4: SITE_THEME_TAG literal site:theme", () => {
  const source = readSource(new URL("lib/theme/cache-tag.ts", SRC_DIR));
  assert.match(source, /export const SITE_THEME_TAG = "site:theme"/);
});

test("F4: las 3 mutaciones llaman revalidateTag(SITE_THEME_TAG, { expire: 0 }) después del result ok; la aplicación no invalida", () => {
  const actions = readSource(ACTIONS_FILE);
  const calls = actions.match(/revalidateTag\(SITE_THEME_TAG,\s*\{\s*expire:\s*0\s*\}\)/g) ?? [];
  assert.equal(calls.length, 3);
  for (const [action, fn] of [
    ["publishSiteThemeAction", "publishSiteTheme"],
    ["restoreSiteThemeAction", "restoreSiteTheme"],
    ["resetSiteThemeAction", "resetSiteTheme"],
  ] as const) {
    const block = exportedAsyncFunctionBlock(actions, action);
    const callIdx = block.indexOf("revalidateTag(SITE_THEME_TAG, { expire: 0 })");
    assert.ok(callIdx > 0, `${action} debe invalidar`);
    const resultIdx = block.indexOf(`await ${fn}(`);
    const okIdx = block.indexOf("if (result.ok)");
    assert.ok(resultIdx > 0 && okIdx > resultIdx, `${action}: orden await → if (result.ok)`);
    assert.ok(callIdx > okIdx, `${action}: invalidar solo tras result.ok`);
  }
  for (const readAction of ["readSiteThemeAction", "listSiteThemeVersionsAction"]) {
    const block = exportedAsyncFunctionBlock(actions, readAction);
    assert.doesNotMatch(block, /revalidateTag/);
  }
  assert.doesNotMatch(readSource(APPLICATION_FILE), /revalidateTag/);
  assert.doesNotMatch(readSource(DATA_FILE), /revalidateTag/);
});

test("F4/AC-26: la feature no aplica tema con JS de cliente ni inyecta HTML/CSS crudo", () => {
  const featureFiles: URL[] = [
    ...listFilesRecursive(new URL("lib/theme/", SRC_DIR)),
    new URL("features/admin/data/theme.ts", SRC_DIR),
    new URL("features/admin/application/theme.ts", SRC_DIR),
    new URL("features/admin/actions/theme.ts", SRC_DIR),
    LAYOUT_FILE,
  ];
  const adminComponents = new URL("features/admin/components/", SRC_DIR);
  for (const file of listFilesRecursive(adminComponents)) {
    if (/theme/i.test(file.pathname)) featureFiles.push(file);
  }
  for (const file of featureFiles) {
    const source = readSource(file);
    const tag = file.pathname.slice(SRC_DIR.pathname.length);
    assert.doesNotMatch(source, /documentElement\.style/, `${tag}: documentElement.style`);
    assert.doesNotMatch(source, /document\.body\.style/, `${tag}: document.body.style`);
    assert.doesNotMatch(source, /setProperty\(\s*["'`]--color/, `${tag}: setProperty(--color)`);
    assert.doesNotMatch(source, /dangerouslySetInnerHTML/, `${tag}: dangerouslySetInnerHTML`);
    assert.doesNotMatch(source, /<style[\s>]/, `${tag}: <style crudo`);
  }
  // En todo src solo se prohíbe manipular custom properties de color o el root desde JS.
  for (const file of listFilesRecursive(SRC_DIR)) {
    const source = readSource(file);
    const tag = file.pathname.slice(SRC_DIR.pathname.length);
    assert.doesNotMatch(source, /documentElement\.style/, `${tag}: documentElement.style`);
    assert.doesNotMatch(source, /setProperty\(\s*["'`]--color/, `${tag}: setProperty(--color)`);
  }
});
