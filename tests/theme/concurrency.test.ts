/**
 * F2 — Concurrencia real (AC-15): 8 publishes y 8 restores en paralelo con el
 * mismo expectedVersion ⇒ exactamente 1 ok, 7 × 409, 1 historial y 1 audit.
 * Usa una base efímera propia para que los commits reales no contaminen la base
 * compartida.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
  createEphemeralTestDatabase,
  dropEphemeralTestDatabase,
  isHappyPathAvailable,
} from "../../scripts/pg-test-harness.mjs";
import {
  publishSiteThemeAction,
  resetSiteThemeAction,
  restoreSiteThemeAction,
} from "../../src/features/admin/actions/theme.ts";
import {
  __endPoolForTests,
  getPool,
} from "../../src/lib/db/pool.ts";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import { hashOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";
import { THEME_DEFAULTS } from "../../src/lib/theme/tokens.ts";
import { resetRevalidations } from "../../scripts/next-cache-stub.mjs";

const CONTEXT_KEY = "__PLAYNEX_HEADERS_CONTEXT__";
const available = isHappyPathAvailable();
const dbTest = available ? test : test.skip;

let ephemeral: { name: string; url: string } | null = null;
let adminUserId = "";
let adminPlaintext = "";
let originalEnv: Record<string, string | undefined> = {};

function themeVariant(index: number) {
  return {
    colors: {
      ...THEME_DEFAULTS.colors,
      brand: `#0002${String(10 + index).padStart(2, "0")}`,
    },
    fontKey: "sora",
  };
}

function withHeaders<T>(fn: () => Promise<T>): Promise<T> {
  const jar = {
    get: (name: string) =>
      adminPlaintext ? { name, value: adminPlaintext } : undefined,
  };
  Reflect.set(globalThis, CONTEXT_KEY, {
    cookies: jar,
    headers: new Headers({ "x-forwarded-for": "203.0.113.15" }),
  });
  return fn().finally(() => {
    Reflect.deleteProperty(globalThis, CONTEXT_KEY);
  });
}

before(async () => {
  if (!available) return;
  originalEnv = {
    DATABASE_URL: process.env.DATABASE_URL,
    PLAYNEX_DB_HARNESS: process.env.PLAYNEX_DB_HARNESS,
  };
  ephemeral = await createEphemeralTestDatabase("theme_concurrency", {
    bootstrap: true,
  });
  process.env.DATABASE_URL = ephemeral.url;
  process.env.PLAYNEX_DB_HARNESS = "1";
  resetRateLimit();

  const pool = getPool();
  const userIdResult = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role, status)
     VALUES ($1, 'x', 'admin', 'active') RETURNING id`,
    [`admin-${randomUUID()}@test.local`],
  );
  adminUserId = userIdResult.rows[0]!.id;
  adminPlaintext = randomUUID();
  await pool.query(
    `INSERT INTO sessions (user_id, token_hash, expires_at)
     VALUES ($1, $2, now() + interval '1 hour')`,
    [adminUserId, hashOpaqueToken(adminPlaintext)],
  );
});

after(async () => {
  if (!available) return;
  await __endPoolForTests();
  if (ephemeral) await dropEphemeralTestDatabase(ephemeral.url);
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  resetRateLimit();
});

dbTest("AC-15: 8 publishes paralelos ⇒ 1 ok, 7 conflictos, 1 fila/historial/audit", async () => {
  await withHeaders(async () => {
    resetRevalidations();
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        publishSiteThemeAction({
          expectedVersion: 0,
          theme: themeVariant(index),
        }),
      ),
    );
    const ok = results.filter((result) => result.ok);
    const conflicts = results.filter(
      (result) => !result.ok && result.error.code === "THEME_CONFLICT",
    );
    assert.equal(ok.length, 1, JSON.stringify(results));
    assert.equal(conflicts.length, 7);

    const pool = getPool();
    const themeCount = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM site_theme`,
    );
    assert.equal(themeCount.rows[0]?.n, 1);
    const history = await pool.query<{ version: number; change_kind: string }>(
      `SELECT version, change_kind FROM site_theme_versions ORDER BY version`,
    );
    assert.deepEqual(history.rows, [{ version: 1, change_kind: "publish" }]);
    const audits = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_log
        WHERE action = 'site_theme.publish' AND actor_user_id = $1`,
      [adminUserId],
    );
    assert.equal(audits.rows[0]?.n, 1);
  });
});

dbTest("AC-15: 8 restores paralelos ⇒ 1 ok, 7 conflictos, 1 historial/audit y UNIQUE(version)", async () => {
  await withHeaders(async () => {
    resetRateLimit();
    resetRevalidations();
    const v2 = await publishSiteThemeAction({
      expectedVersion: 1,
      theme: { ...themeVariant(5), fontKey: "inter" },
    });
    assert.ok(v2.ok);

    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        restoreSiteThemeAction({ expectedVersion: 2, version: 1 }),
      ),
    );
    const ok = results.filter((result) => result.ok);
    const conflicts = results.filter(
      (result) => !result.ok && result.error.code === "THEME_CONFLICT",
    );
    assert.equal(ok.length, 1, JSON.stringify(results));
    assert.equal(conflicts.length, 7);

    const pool = getPool();
    const history = await pool.query<{ version: number; change_kind: string; restored_from_version: number | null }>(
      `SELECT version, change_kind, restored_from_version
         FROM site_theme_versions ORDER BY version`,
    );
    assert.deepEqual(history.rows, [
      { version: 1, change_kind: "publish", restored_from_version: null },
      { version: 2, change_kind: "publish", restored_from_version: null },
      { version: 3, change_kind: "restore", restored_from_version: 1 },
    ]);
    const duplicates = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM (
         SELECT version FROM site_theme_versions GROUP BY version HAVING count(*) > 1
       ) dup`,
    );
    assert.equal(duplicates.rows[0]?.n, 0);
    const audits = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_log
        WHERE action = 'site_theme.restore' AND actor_user_id = $1`,
      [adminUserId],
    );
    assert.equal(audits.rows[0]?.n, 1);

    const reset = await resetSiteThemeAction({ expectedVersion: 3 });
    assert.ok(reset.ok);
    assert.equal(reset.data.noop, false);
  });
});
