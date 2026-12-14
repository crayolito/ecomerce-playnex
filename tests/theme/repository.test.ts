/**
 * F1 — Persistencia del tema sobre PG real (`playnex_applytema_test`).
 * Cada test corre en una TX con ROLLBACK; las escrituras usan savepoints.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import {
  listSiteThemeVersions,
  publishSiteTheme,
  readSiteTheme,
  resetSiteTheme,
  restoreSiteTheme,
} from "../../src/features/admin/application/theme.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { ERROR_HTTP_STATUS, THEME_INVALID } from "../../src/lib/errors/codes.ts";
import { buildThemeStyle } from "../../src/lib/theme/emission.ts";
import { deriveActionText } from "../../src/lib/theme/derive-action-text.ts";
import { THEME_COLOR_KEYS, THEME_DEFAULTS } from "../../src/lib/theme/tokens.ts";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

const available = isHappyPathAvailable();
let sharedPool: Pool | null = null;

async function testPool(): Promise<Pool> {
  if (!sharedPool) {
    const url = resolveTestDatabaseUrl();
    assert.ok(url);
    ensureSchemaOnce(url);
    sharedPool = await openHarnessPool(url);
  }
  return sharedPool;
}

after(async () => {
  if (sharedPool) await sharedPool.end();
});

function savepointPool(
  c: PoolClient,
  opts: { failAudit?: boolean } = {},
): AdminDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT theme_repo");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT theme_repo");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT theme_repo");
      if (opts.failAudit && text.includes("INSERT INTO audit_log")) {
        return Promise.reject(new Error("audit sink forzado a fallar"));
      }
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as unknown as AdminDeps["pool"];
}

function depsFor(
  client: PoolClient,
  session: SessionDTO | null,
  opts: { failAudit?: boolean } = {},
): AdminDeps {
  return {
    getSession: async () => session,
    getIp: async () => null,
    pool: savepointPool(client, opts),
    invalidate: () => {},
    securitySink: () => {},
  };
}

async function seedAdmin(
  c: PoolClient,
  fullName: string | null = null,
): Promise<SessionDTO> {
  const userId = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, role, full_name)
     VALUES ($1, $2, 'x', 'admin', $3)`,
    [userId, `admin-${userId}@test.local`, fullName],
  );
  return { userId, role: "admin" };
}

function normalizedDefaults() {
  const colors: Record<string, string> = {};
  for (const key of THEME_COLOR_KEYS) {
    colors[key] = THEME_DEFAULTS.colors[key].toLowerCase();
  }
  return { colors, fontKey: "sora" };
}

function themeVariant(index: number, fontKey = "sora") {
  return {
    colors: { ...THEME_DEFAULTS.colors, brand: `#0002${String(10 + index).padStart(2, "0")}` },
    fontKey,
  };
}

async function countRows(c: PoolClient, sql: string, params: unknown[] = []): Promise<number> {
  const result = await c.query<{ n: number }>(sql, params);
  return result.rows[0]?.n ?? 0;
}

test("AC-12/3: publish v1→v2, normaliza hex, historial y audit before/after", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    resetRateLimit();
    const admin = await seedAdmin(c);
    const deps = depsFor(c, admin);

    const first = await publishSiteTheme(deps, {
      expectedVersion: 0,
      theme: { ...themeVariant(1), colors: { ...THEME_DEFAULTS.colors, brand: "#0002AA" } },
    });
    assert.ok(first.ok, JSON.stringify(first));
    assert.equal(first.data.version, 1);
    assert.equal(first.data.isActive, true);
    assert.equal(first.data.theme.colors.brand, "#0002aa");
    assert.equal(first.data.theme.fontKey, "sora");

    const v2Theme = {
      colors: { ...THEME_DEFAULTS.colors, brand: "#000299", bg: "#0b0f19" },
      fontKey: "inter",
    };
    const second = await publishSiteTheme(deps, { expectedVersion: 1, theme: v2Theme });
    assert.ok(second.ok, JSON.stringify(second));
    assert.equal(second.data.version, 2);
    assert.equal(second.data.theme.fontKey, "inter");
    assert.equal(second.data.theme.colors.brand, "#000299");

    const row = await c.query<{
      version: number;
      is_active: boolean;
      updated_by: string | null;
      color_brand: string;
      font_key: string;
    }>(`SELECT version, is_active, updated_by, color_brand, font_key FROM site_theme WHERE id = true`);
    assert.equal(row.rows[0]?.version, 2);
    assert.equal(row.rows[0]?.is_active, true);
    assert.equal(row.rows[0]?.updated_by, admin.userId);
    assert.equal(row.rows[0]?.color_brand, "#000299");
    assert.equal(row.rows[0]?.font_key, "inter");

    const history = await c.query<{ version: number; change_kind: string }>(
      `SELECT version, change_kind FROM site_theme_versions ORDER BY version`,
    );
    assert.deepEqual(history.rows, [
      { version: 1, change_kind: "publish" },
      { version: 2, change_kind: "publish" },
    ]);

    const audits = await c.query<{
      action: string;
      entity_type: string;
      entity_id: string | null;
      before: unknown;
      after: unknown;
    }>(
      `SELECT action, entity_type, entity_id, before, after
         FROM audit_log
        WHERE actor_user_id = $1 AND action = 'site_theme.publish'
        ORDER BY id`,
      [admin.userId],
    );
    assert.equal(audits.rows.length, 2);
    assert.equal(audits.rows[1]?.entity_type, "site_theme");
    assert.equal(audits.rows[1]?.entity_id, "true");
    assert.deepEqual(audits.rows[0]?.before, null);
    assert.deepEqual(audits.rows[1]?.before, {
      colors: { ...normalizedDefaults().colors, brand: "#0002aa" },
      fontKey: "sora",
      version: 1,
      isActive: true,
    });
    const expectedAfter = {
      colors: { ...normalizedDefaults().colors, brand: "#000299" },
      fontKey: "inter",
      version: 2,
      isActive: true,
    };
    assert.deepEqual(audits.rows[1]?.after, expectedAfter);
    for (const audit of audits.rows) {
      const serialized = JSON.stringify(audit);
      assert.ok(!serialized.includes("css"));
      assert.ok(!serialized.includes("html"));
      assert.ok(!serialized.includes("body"));
      assert.ok(!serialized.includes("<"));
    }
  });
});

test("AC-13/14: expectedVersion inválido ⇒ 409 sin escrituras ni audit; sin fila expected=1 ⇒ 409", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    resetRateLimit();
    const admin = await seedAdmin(c);
    const deps = depsFor(c, admin);

    const noRow = await publishSiteTheme(deps, {
      expectedVersion: 1,
      theme: themeVariant(1),
    });
    assert.ok(!noRow.ok);
    assert.equal(noRow.error.code, "THEME_CONFLICT");
    assert.equal(ERROR_HTTP_STATUS.THEME_CONFLICT, 409);
    assert.equal(await countRows(c, `SELECT count(*)::int AS n FROM site_theme`), 0);
    assert.equal(await countRows(c, `SELECT count(*)::int AS n FROM site_theme_versions`), 0);
    assert.equal(await countRows(c, `SELECT count(*)::int AS n FROM audit_log WHERE actor_user_id = $1`, [admin.userId]), 0);

    assert.ok((await publishSiteTheme(deps, { expectedVersion: 0, theme: themeVariant(1) })).ok);
    assert.ok((await publishSiteTheme(deps, { expectedVersion: 1, theme: { ...themeVariant(2), fontKey: "inter" } })).ok);

    const beforeHist = await countRows(c, `SELECT count(*)::int AS n FROM site_theme_versions`);
    const beforeAudit = await countRows(c, `SELECT count(*)::int AS n FROM audit_log WHERE actor_user_id = $1`, [admin.userId]);

    for (const stale of [0, 1]) {
      const r = await publishSiteTheme(deps, {
        expectedVersion: stale,
        theme: { ...themeVariant(3), fontKey: "manrope" },
      });
      assert.ok(!r.ok);
      assert.equal(r.error.code, "THEME_CONFLICT");
    }
    assert.equal(await countRows(c, `SELECT count(*)::int AS n FROM site_theme_versions`), beforeHist);
    assert.equal(await countRows(c, `SELECT count(*)::int AS n FROM audit_log WHERE actor_user_id = $1`, [admin.userId]), beforeAudit);

    const read = await readSiteTheme(deps, {});
    assert.ok(read.ok);
    assert.equal(read.data.version, 2);
    assert.equal(read.data.source, "custom");
    assert.equal(read.data.isActive, true);
    assert.equal(read.data.theme?.fontKey, "inter");
  });
});

test("AC-3/4/6/24: hex/font/extra/contraste fallan sin escribir código correcto", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    resetRateLimit();
    const admin = await seedAdmin(c);
    const deps = depsFor(c, admin);

    const invalidPayloads: unknown[] = [
      { expectedVersion: 0, theme: { colors: { ...THEME_DEFAULTS.colors, brand: "#FFF" }, fontKey: "sora" } },
      { expectedVersion: 0, theme: { colors: { ...THEME_DEFAULTS.colors, brand: "#000</style><script>" }, fontKey: "sora" } },
      { expectedVersion: 0, theme: { colors: { ...THEME_DEFAULTS.colors, fontUrl: "https://x" }, fontKey: "sora" } },
      { expectedVersion: 0, theme: { colors: { ...THEME_DEFAULTS.colors, elevation: "#000000" }, fontKey: "sora" } },
      { expectedVersion: 0, theme: { colors: THEME_DEFAULTS.colors, fontKey: "Sora" } },
    ];
    const { danger: _danger, ...eight } = THEME_DEFAULTS.colors;
    invalidPayloads.push({
      expectedVersion: 0,
      theme: { colors: eight, fontKey: "sora" },
    });
    for (const raw of invalidPayloads) {
      resetRateLimit();
      const r = await publishSiteTheme(deps, raw);
      assert.ok(!r.ok);
      assert.equal(r.error.code, THEME_INVALID);
      assert.equal(ERROR_HTTP_STATUS.THEME_INVALID, 422);
    }

    resetRateLimit();
    const contrast = await publishSiteTheme(deps, {
      expectedVersion: 0,
      theme: {
        colors: {
          ...THEME_DEFAULTS.colors,
          brand: "#888888",
          success: "#101010",
        },
        fontKey: "sora",
      },
    });
    assert.ok(!contrast.ok);
    assert.equal(contrast.error.code, "THEME_CONTRAST_FAILED");
    assert.equal(ERROR_HTTP_STATUS.THEME_CONTRAST_FAILED, 422);
    assert.deepEqual(Object.keys(contrast.error.fields ?? {}).sort(), [
      "success/bg",
      "success/surface",
      "text/brand",
    ]);

    resetRateLimit();
    const extraRoot = await publishSiteTheme(deps, {
      expectedVersion: 0,
      theme: themeVariant(1),
      isActive: false,
    });
    assert.ok(!extraRoot.ok);
    assert.equal(extraRoot.error.code, "VALIDATION_FAILED");

    assert.equal(await countRows(c, `SELECT count(*)::int AS n FROM site_theme`), 0);
    assert.equal(await countRows(c, `SELECT count(*)::int AS n FROM site_theme_versions`), 0);
    assert.equal(await countRows(c, `SELECT count(*)::int AS n FROM audit_log WHERE actor_user_id = $1`, [admin.userId]), 0);
  });
});

test("AC-16: restore v1 sobre v3 ⇒ v4 con valores v1, historial intacto y 404 inexistente", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    resetRateLimit();
    const admin = await seedAdmin(c);
    const deps = depsFor(c, admin);

    const v1Theme = { ...themeVariant(1), fontKey: "inter" };
    assert.ok((await publishSiteTheme(deps, { expectedVersion: 0, theme: v1Theme })).ok);
    assert.ok((await publishSiteTheme(deps, { expectedVersion: 1, theme: { ...themeVariant(2), fontKey: "manrope" } })).ok);
    assert.ok((await publishSiteTheme(deps, { expectedVersion: 2, theme: { ...themeVariant(3), fontKey: "sora" } })).ok);

    const beforeRows = await c.query(
      `SELECT version, color_brand, color_bg, color_surface, color_text, color_muted,
              color_action, color_success, color_warning, color_danger, font_key,
              change_kind, restored_from_version
         FROM site_theme_versions WHERE version <= 3 ORDER BY version`,
    );

    const restored = await restoreSiteTheme(deps, { expectedVersion: 3, version: 1 });
    assert.ok(restored.ok, JSON.stringify(restored));
    assert.equal(restored.data.version, 4);
    assert.equal(restored.data.restoredFromVersion, 1);
    assert.equal(restored.data.theme.fontKey, "inter");
    assert.equal(restored.data.theme.colors.brand, "#000211");

    const afterRows = await c.query(
      `SELECT version, color_brand, color_bg, color_surface, color_text, color_muted,
              color_action, color_success, color_warning, color_danger, font_key,
              change_kind, restored_from_version
         FROM site_theme_versions WHERE version <= 3 ORDER BY version`,
    );
    assert.deepEqual(afterRows.rows, beforeRows.rows);

    const v4 = await c.query<{ change_kind: string; restored_from_version: number | null; font_key: string }>(
      `SELECT change_kind, restored_from_version, font_key FROM site_theme_versions WHERE version = 4`,
    );
    assert.equal(v4.rows[0]?.change_kind, "restore");
    assert.equal(v4.rows[0]?.restored_from_version, 1);
    assert.equal(v4.rows[0]?.font_key, "inter");

    const audit = await c.query<{ after: unknown }>(
      `SELECT after FROM audit_log WHERE actor_user_id = $1 AND action = 'site_theme.restore'`,
      [admin.userId],
    );
    assert.equal(audit.rows.length, 1);
    const after = audit.rows[0]?.after as { restoredFromVersion?: number } | undefined;
    assert.equal(after?.restoredFromVersion, 1);

    const histBefore = await countRows(c, `SELECT count(*)::int AS n FROM site_theme_versions`);
    const missing = await restoreSiteTheme(deps, { expectedVersion: 4, version: 99 });
    assert.ok(!missing.ok);
    assert.equal(missing.error.code, "THEME_VERSION_NOT_FOUND");
    assert.equal(ERROR_HTTP_STATUS.THEME_VERSION_NOT_FOUND, 404);
    assert.equal(await countRows(c, `SELECT count(*)::int AS n FROM site_theme_versions`), histBefore);
  });
});

test("AC-17: reset ⇒ defaults+sora inactivo, noop con audit, expected viejo 409", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    resetRateLimit();
    const admin = await seedAdmin(c);
    const deps = depsFor(c, admin);

    const noRowReset = await resetSiteTheme(deps, { expectedVersion: 0 });
    assert.ok(noRowReset.ok);
    assert.deepEqual(noRowReset.data, { version: 0, noop: true });
    assert.equal(await countRows(c, `SELECT count(*)::int AS n FROM site_theme`), 0);
    assert.equal(await countRows(c, `SELECT count(*)::int AS n FROM site_theme_versions`), 0);
    const initialAudit = await c.query<{ before: unknown; after: unknown }>(
      `SELECT before, after FROM audit_log WHERE actor_user_id = $1 AND action = 'site_theme.reset'`,
      [admin.userId],
    );
    assert.equal(initialAudit.rows.length, 1);
    assert.deepEqual(initialAudit.rows[0]?.before, null);
    assert.deepEqual(initialAudit.rows[0]?.after, null);

    assert.ok((await publishSiteTheme(deps, { expectedVersion: 0, theme: themeVariant(1) })).ok);
    const reset = await resetSiteTheme(deps, { expectedVersion: 1 });
    assert.ok(reset.ok, JSON.stringify(reset));
    assert.deepEqual(reset.data, { version: 2, noop: false });

    const row = await c.query<{
      version: number;
      is_active: boolean;
      font_key: string;
      color_brand: string;
      color_text: string;
      color_action: string;
    }>(
      `SELECT version, is_active, font_key, color_brand, color_text, color_action
         FROM site_theme WHERE id = true`,
    );
    assert.equal(row.rows[0]?.version, 2);
    assert.equal(row.rows[0]?.is_active, false);
    assert.equal(row.rows[0]?.font_key, "sora");
    assert.equal(row.rows[0]?.color_brand, normalizedDefaults().colors.brand);
    assert.equal(row.rows[0]?.color_text, normalizedDefaults().colors.text);
    assert.equal(row.rows[0]?.color_action, normalizedDefaults().colors.action);

    const hist = await c.query<{ change_kind: string; version: number }>(
      `SELECT version, change_kind FROM site_theme_versions ORDER BY version`,
    );
    assert.deepEqual(hist.rows, [
      { version: 1, change_kind: "publish" },
      { version: 2, change_kind: "reset" },
    ]);

    const read = await readSiteTheme(deps, {});
    assert.ok(read.ok);
    assert.equal(read.data.source, "default");
    assert.equal(read.data.isActive, false);
    assert.equal(read.data.version, 2);
    assert.ok(read.data.theme);
    const actionText = deriveActionText(read.data.theme.colors);
    assert.ok(actionText);
    assert.equal(
      buildThemeStyle({
        theme: read.data.theme,
        actionText,
        version: read.data.version,
        isActive: read.data.isActive,
      }),
      undefined,
    );

    const auditCount = await countRows(
      c,
      `SELECT count(*)::int AS n FROM audit_log WHERE actor_user_id = $1 AND action = 'site_theme.reset'`,
      [admin.userId],
    );
    const noop = await resetSiteTheme(deps, { expectedVersion: 2 });
    assert.ok(noop.ok);
    assert.deepEqual(noop.data, { version: 2, noop: true });
    assert.equal(await countRows(c, `SELECT count(*)::int AS n FROM site_theme_versions`), 2);
    assert.equal(
      await countRows(
        c,
        `SELECT count(*)::int AS n FROM audit_log WHERE actor_user_id = $1 AND action = 'site_theme.reset'`,
        [admin.userId],
      ),
      auditCount + 1,
    );
    const latest = await c.query<{ before: unknown; after: unknown }>(
      `SELECT before, after FROM audit_log
        WHERE actor_user_id = $1 AND action = 'site_theme.reset'
        ORDER BY id DESC LIMIT 1`,
      [admin.userId],
    );
    assert.deepEqual(latest.rows[0]?.before, latest.rows[0]?.after);
    assert.deepEqual(latest.rows[0]?.after, {
      colors: normalizedDefaults().colors,
      fontKey: "sora",
      version: 2,
      isActive: false,
    });

    const stale = await resetSiteTheme(deps, { expectedVersion: 1 });
    assert.ok(!stale.ok);
    assert.equal(stale.error.code, "THEME_CONFLICT");
  });
});

test("AC-12: si el audit falla, rollback total de la publicación", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    resetRateLimit();
    const admin = await seedAdmin(c);
    assert.ok(
      (await publishSiteTheme(depsFor(c, admin), { expectedVersion: 0, theme: themeVariant(1) })).ok,
    );

    const failed = await publishSiteTheme(depsFor(c, admin, { failAudit: true }), {
      expectedVersion: 1,
      theme: { ...themeVariant(2), fontKey: "inter" },
    });
    assert.ok(!failed.ok);
    assert.equal(failed.error.code, "CATALOG_UNAVAILABLE");

    const row = await c.query<{ version: number }>(`SELECT version FROM site_theme WHERE id = true`);
    assert.equal(row.rows[0]?.version, 1);
    assert.equal(await countRows(c, `SELECT count(*)::int AS n FROM site_theme_versions`), 1);
    assert.equal(
      await countRows(
        c,
        `SELECT count(*)::int AS n FROM audit_log WHERE actor_user_id = $1 AND action = 'site_theme.publish'`,
        [admin.userId],
      ),
      1,
    );
  });
});

test("AC-16/27: listThemeVersions con actor fullName nullable y límite", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    resetRateLimit();
    const admin = await seedAdmin(c, "Ana Admin");
    const deps = depsFor(c, admin);
    assert.ok((await publishSiteTheme(deps, { expectedVersion: 0, theme: themeVariant(1) })).ok);
    assert.ok((await publishSiteTheme(deps, { expectedVersion: 1, theme: { ...themeVariant(2), fontKey: "inter" } })).ok);

    const full = await listSiteThemeVersions(deps, {});
    assert.ok(full.ok);
    assert.equal(full.data.versions.length, 2);
    const firstVersion = full.data.versions[0];
    assert.ok(firstVersion);
    assert.equal(firstVersion.version, 2);
    assert.ok(firstVersion.actor);
    assert.equal(firstVersion.actor.fullName, "Ana Admin");
    assert.equal("colors" in firstVersion, false);

    const one = await listSiteThemeVersions(deps, { limit: 1 });
    assert.ok(one.ok);
    assert.equal(one.data.versions.length, 1);

    for (const limit of [0, 51, 1.5, "50"]) {
      resetRateLimit();
      const bad = await listSiteThemeVersions(deps, { limit });
      assert.ok(!bad.ok);
      assert.equal(bad.error.code, "VALIDATION_FAILED");
    }
  });
});
