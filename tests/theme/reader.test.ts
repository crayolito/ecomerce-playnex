import assert from "node:assert/strict";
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
