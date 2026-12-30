/**
 * AC-SYNC-3 — "Sincronizar ahora" contra la BD de test real (gated sin
 * DATABASE_URL_TEST): cooldown de 5 min por proveedor, rate limit de 10/h por
 * admin, proveedor deshabilitado/inexistente y que un click válido dispara el
 * sync con trigger manual + audit. Sin llamadas de red reales (fetch stub).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { forceProviderSync } from "../../src/features/vemper/application/force-provider-sync.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

const hasDb = isHappyPathAvailable();
let sharedPool: Pool | null = null;

async function db(): Promise<Pool> {
  if (!sharedPool) {
    const url = resolveTestDatabaseUrl();
    assert.ok(url);
    ensureSchemaOnce(url);
    sharedPool = await openHarnessPool(url);
  }
  return sharedPool;
}

afterEach(async () => {
  if (!hasDb) return;
  const c = await db();
  await cleanupProvider(c, "zonamovie");
});

after(async () => {
  if (sharedPool) await sharedPool.end();
});

/**
 * Un admin nuevo por test: el rate limit (10/h) cuenta corridas del actor y una
 * BD de test compartida entre casos haría que los tests se ensucien entre sí.
 */
async function adminDeps(): Promise<{ deps: AdminDeps; userId: string }> {
  const c = await db();
  const userId = randomUUID();
  const email = `fsync_${userId.slice(0, 8)}@test.local`;
  await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`, [
    userId,
    email,
  ]);
  const session: SessionDTO = { userId, email, role: "admin", emailVerified: true } as SessionDTO;
  return {
    deps: {
      getSession: async () => session,
      getIp: async () => "127.0.0.1",
      pool: c,
      invalidate: () => undefined,
      securitySink: () => undefined,
    },
    userId,
  };
}

function newProvider(): string {
  return "zonamovie";
}

async function cleanupProvider(c: Pool, provider: string): Promise<void> {
  await c.query(`DELETE FROM provider_sync_runs WHERE provider = $1`, [provider]);
  await c.query(`DELETE FROM provider_accounts WHERE provider = $1`, [provider]);
}

async function seedAccount(c: Pool, provider: string, enabled = true): Promise<void> {
  await c.query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, balance_amount, low_balance_threshold,
        sync_interval_minutes, stale_after_intervals, credits_usd_rate)
     VALUES ($1, $1, $2, 'CREDITS', 500, 50, 30, 3, 0.02)`,
    [provider, enabled],
  );
}

async function seedForcedRuns(
  c: Pool,
  provider: string,
  requestedBy: string,
  minutesAgo: number[],
): Promise<void> {
  for (const minutes of minutesAgo) {
    await c.query(
      `INSERT INTO provider_sync_runs (provider, status, "trigger", requested_by, started_at)
       VALUES ($1, 'ok', 'manual', $2, now() - make_interval(mins => $3))`,
      [provider, requestedBy, minutes],
    );
  }
}

/** Sin red: cualquier endpoint del proveedor responde 503 (transient). */
async function withFetchDown<T>(run: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response("unavailable", { status: 503 })) as typeof fetch;
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
}

test("proveedor inexistente ⇒ PROVIDER_ACCOUNT_NOT_FOUND, sin crear corrida", { skip: !hasDb }, async () => {
  const { deps } = await adminDeps();
  const provider = newProvider();
  const result = await forceProviderSync(deps, { provider });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, "PROVIDER_ACCOUNT_NOT_FOUND");
  const runs = await (await db()).query(`SELECT 1 FROM provider_sync_runs WHERE provider = $1`, [provider]);
  assert.equal(runs.rowCount, 0);
});

test("proveedor deshabilitado ⇒ PROVIDER_DISABLED", { skip: !hasDb }, async () => {
  const { deps } = await adminDeps();
  const c = await db();
  const provider = newProvider();
  await cleanupProvider(c, provider);
  await seedAccount(c, provider, false);
  const result = await forceProviderSync(deps, { provider });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, "PROVIDER_DISABLED");
});

test("último intento hace menos de 5 min ⇒ PROVIDER_SYNC_COOLDOWN", { skip: !hasDb }, async () => {
  const { deps, userId } = await adminDeps();
  const c = await db();
  const provider = newProvider();
  await cleanupProvider(c, provider);
  await seedAccount(c, provider);
  await seedForcedRuns(c, provider, userId, [2]);
  const result = await forceProviderSync(deps, { provider });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, "PROVIDER_SYNC_COOLDOWN");
});

test("11 syncs forzados del mismo admin en la hora ⇒ PROVIDER_SYNC_RATE_LIMITED", { skip: !hasDb }, async () => {
  const { deps, userId } = await adminDeps();
  const c = await db();
  const provider = newProvider();
  await cleanupProvider(c, provider);
  await seedAccount(c, provider);
  // Cooldown vencido (el más reciente hace 6 min) pero 10 corridas manuales en la ventana.
  await seedForcedRuns(c, provider, userId, [6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  const result = await forceProviderSync(deps, { provider });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, "PROVIDER_SYNC_RATE_LIMITED");
});

test("click válido ⇒ corrida con trigger manual, audit y sync fuera de la reserva", { skip: !hasDb }, async () => {
  const { deps, userId } = await adminDeps();
  const c = await db();
  const provider = newProvider();
  await cleanupProvider(c, provider);
  await seedAccount(c, provider);
  await seedForcedRuns(c, provider, userId, [6]);

  const result = await withFetchDown(() => forceProviderSync(deps, { provider }));
  // El proveedor cae (503): la reserva ya quedó auditada y la corrida registrada como failed.
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.data.provider, provider);
    assert.equal(result.data.alreadyRunning, false);
    assert.equal(result.data.sync.status, "failed");
  }

  const run = await c.query<{ trigger: string; requested_by: string; status: string }>(
    `SELECT "trigger", requested_by, status FROM provider_sync_runs
      WHERE provider = $1 ORDER BY started_at DESC LIMIT 1`,
    [provider],
  );
  assert.equal(run.rows[0]?.trigger, "manual");
  assert.equal(run.rows[0]?.requested_by, userId);
  assert.equal(run.rows[0]?.status, "failed");

  const audit = await c.query(
    `SELECT 1 FROM audit_log WHERE action = 'provider.sync.forced' AND entity_id = $1`,
    [provider],
  );
  assert.ok((audit.rowCount ?? 0) >= 1);

  // La reserva consumió cooldown: un segundo click inmediato no vuelve a llamar.
  const again = await forceProviderSync(deps, { provider });
  assert.equal(again.ok, false);
  if (!again.ok) assert.equal(again.error.code, "PROVIDER_SYNC_COOLDOWN");
});
