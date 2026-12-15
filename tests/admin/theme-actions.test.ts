/**
 * F3 — Casos de uso de admin del tema sobre PG real (`playnex_applytema_test`):
 * authz 401/403 en las 5 acciones, rate limit 429, validación/mass assignment y
 * contraste fallido sin escrituras ni audit.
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
import {
  ADMIN_MUTATION_LIMIT,
  ADMIN_MUTATION_WINDOW_MS,
} from "../../src/features/admin/data/admin-mutation.ts";
import { ERROR_HTTP_STATUS } from "../../src/lib/errors/codes.ts";
import type { SecurityEvent } from "../../src/lib/log/security-event.ts";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";
import { THEME_DEFAULTS } from "../../src/lib/theme/tokens.ts";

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

function savepointPool(c: PoolClient): AdminDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT theme_actions");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT theme_actions");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT theme_actions");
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
  opts: {
    now?: () => Date;
    events?: SecurityEvent[];
  } = {},
): AdminDeps {
  return {
    getSession: async () => session,
    getIp: async () => "198.51.100.23",
    pool: savepointPool(client),
    invalidate: () => {},
    securitySink: (event) => {
      opts.events?.push(event);
    },
    clock: { now: opts.now ?? (() => new Date("2026-12-14T12:00:00.000Z")) },
  };
}

async function seedAdmin(c: PoolClient): Promise<SessionDTO> {
  const userId = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, role, full_name)
     VALUES ($1, $2, 'x', 'admin', 'Theme Admin')`,
    [userId, `theme-admin-${userId}@test.local`],
  );
  return { userId, role: "admin" };
}

async function counts(c: PoolClient) {
  const theme = await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM site_theme`);
  const versions = await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM site_theme_versions`);
  const audit = await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM audit_log`);
  return {
    theme: theme.rows[0]?.n ?? 0,
    versions: versions.rows[0]?.n ?? 0,
    audit: audit.rows[0]?.n ?? 0,
  };
}

function validTheme(overrides: Record<string, unknown> = {}) {
  return {
    colors: { ...THEME_DEFAULTS.colors, ...overrides },
    fontKey: "sora",
  };
}

test("F3 authz: sin sesión ⇒ 401 y customer/reseller ⇒ 403 en las 5 acciones, 0 escrituras/audit", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    resetRateLimit();
    const admin = await seedAdmin(c);
    // Asegura que las lecturas/escrituras tienen una fila que podrían tocar si fallara el authz.
    assert.ok(
      (await publishSiteTheme(depsFor(c, admin), { expectedVersion: 0, theme: validTheme() })).ok,
    );
    const baseline = await counts(c);

    const calls: Array<{
      name: string;
      run: (deps: AdminDeps) => Promise<{ ok: boolean; error?: { code: string } }>;
    }> = [
      { name: "publishSiteTheme", run: (d) => publishSiteTheme(d, { expectedVersion: 1, theme: validTheme() }) },
      { name: "restoreSiteTheme", run: (d) => restoreSiteTheme(d, { expectedVersion: 1, version: 1 }) },
      { name: "resetSiteTheme", run: (d) => resetSiteTheme(d, { expectedVersion: 1 }) },
      { name: "readSiteTheme", run: (d) => readSiteTheme(d, {}) },
      { name: "listSiteThemeVersions", run: (d) => listSiteThemeVersions(d, {}) },
    ];

    for (const session of [
      null,
      { userId: randomUUID(), role: "customer" } satisfies SessionDTO,
      { userId: randomUUID(), role: "reseller" } satisfies SessionDTO,
    ]) {
      const events: SecurityEvent[] = [];
      for (const call of calls) {
        resetRateLimit();
        const result = await call.run(depsFor(c, session, { events }));
        assert.equal(result.ok, false, `${call.name} con ${session?.role ?? "anon"}`);
        const expected = session ? "FORBIDDEN" : "UNAUTHENTICATED";
        assert.equal(result.error?.code, expected, `${call.name} con ${session?.role ?? "anon"}`);
        assert.equal(ERROR_HTTP_STATUS[expected], session ? 403 : 401);
      }
      assert.ok(events.length >= calls.length, "deben emitir eventos de seguridad");
      assert.ok(events.some((event) => event.event === "authn_missing" || event.event === "authz_denied"));
    }

    assert.deepEqual(await counts(c), baseline);
  });
});

test("F3 rate-limit: llamada 31 en ventana ⇒ 429 con retryAfterSec, sin escrituras; ventana nueva permite", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    resetRateLimit();
    const admin = await seedAdmin(c);
    let nowMs = Date.parse("2026-12-14T12:00:00.000Z");
    const deps = depsFor(c, admin, { now: () => new Date(nowMs) });
    const baseline = await counts(c);
    const invalid = {
      expectedVersion: 0,
      theme: validTheme({ brand: "#FFF" }),
    };

    for (let i = 0; i < ADMIN_MUTATION_LIMIT; i += 1) {
      const r = await publishSiteTheme(deps, invalid);
      assert.equal(r.ok, false);
      assert.notEqual(r.error.code, "RATE_LIMITED");
    }
    const limited = await publishSiteTheme(deps, invalid);
    assert.ok(!limited.ok);
    assert.equal(limited.error.code, "RATE_LIMITED");
    assert.equal(ERROR_HTTP_STATUS.RATE_LIMITED, 429);
    const retryAfterSec = limited.error.retryAfterSec ?? -1;
    assert.ok(retryAfterSec > 0);
    assert.ok(retryAfterSec <= ADMIN_MUTATION_WINDOW_MS / 1000);
    assert.deepEqual(await counts(c), baseline);

    nowMs += ADMIN_MUTATION_WINDOW_MS + 1;
    const nextWindow = await publishSiteTheme(deps, invalid);
    assert.ok(!nextWindow.ok);
    assert.notEqual(nextWindow.error.code, "RATE_LIMITED");
  });
});

test("F3 validación: mass assignment, hex/fuente inválidos y contraste fallido sin escrituras", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    resetRateLimit();
    const admin = await seedAdmin(c);
    const deps = depsFor(c, admin);
    const baseline = await counts(c);

    const extraRoot: Record<string, unknown> = {};
    for (const key of ["isActive", "version", "updatedBy", "css", "innerHTML", "style"]) {
      extraRoot[key] = key === "isActive" ? false : "x";
    }
    const cases: Array<{ raw: unknown; code: string }> = [
      {
        raw: { expectedVersion: 0, theme: validTheme(), ...extraRoot },
        code: "VALIDATION_FAILED",
      },
      { raw: { expectedVersion: -1, theme: validTheme() }, code: "VALIDATION_FAILED" },
      { raw: { expectedVersion: "0", theme: validTheme() }, code: "VALIDATION_FAILED" },
      {
        raw: { expectedVersion: 0, theme: validTheme({ brand: "#FFF" }) },
        code: "THEME_INVALID",
      },
      {
        raw: { expectedVersion: 0, theme: validTheme({ brand: "FFFFFF" }) },
        code: "THEME_INVALID",
      },
      {
        raw: { expectedVersion: 0, theme: validTheme({ brand: "rgb(0,0,0)" }) },
        code: "THEME_INVALID",
      },
      {
        raw: {
          expectedVersion: 0,
          theme: validTheme({ brand: "url(javascript:alert(1))" }),
        },
        code: "THEME_INVALID",
      },
      {
        raw: { expectedVersion: 0, theme: validTheme({ brand: "</style><script>alert(1)</script>" }) },
        code: "THEME_INVALID",
      },
      {
        raw: { expectedVersion: 0, theme: { colors: THEME_DEFAULTS.colors, fontKey: "Sora" } },
        code: "THEME_INVALID",
      },
      {
        raw: { expectedVersion: 0, theme: { colors: THEME_DEFAULTS.colors, fontKey: "var(--x)" } },
        code: "THEME_INVALID",
      },
    ];

    for (const entry of cases) {
      resetRateLimit();
      const result = await publishSiteTheme(deps, entry.raw);
      assert.ok(!result.ok, JSON.stringify(entry.raw));
      assert.equal(result.error.code, entry.code, JSON.stringify(result.error));
      assert.equal(ERROR_HTTP_STATUS[entry.code], 422);
    }

    resetRateLimit();
    const contrast = await publishSiteTheme(deps, {
      expectedVersion: 0,
      theme: validTheme({ brand: "#888888", success: "#101010" }),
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
    const extraThemeKey = await publishSiteTheme(deps, {
      expectedVersion: 0,
      theme: { ...validTheme(), fontUrl: "https://fonts.googleapis.com" },
    });
    assert.ok(!extraThemeKey.ok);
    assert.equal(extraThemeKey.error.code, "THEME_INVALID");

    assert.deepEqual(await counts(c), baseline);
  });
});

test("F3 read/list no escriben audit ni mutan estado", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    resetRateLimit();
    const admin = await seedAdmin(c);
    const deps = depsFor(c, admin);
    assert.ok((await publishSiteTheme(deps, { expectedVersion: 0, theme: validTheme() })).ok);
    const baseline = await counts(c);

    resetRateLimit();
    assert.ok((await readSiteTheme(deps, {})).ok);
    resetRateLimit();
    assert.ok((await listSiteThemeVersions(deps, { limit: 10 })).ok);
    assert.deepEqual(await counts(c), baseline);

    resetRateLimit();
    const extraRead = await readSiteTheme(deps, { unexpected: true });
    assert.ok(!extraRead.ok);
    assert.equal(extraRead.error.code, "VALIDATION_FAILED");
  });
});
