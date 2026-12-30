/**
 * U25 — contrato observable congelado de los ticks de proveedores (AC-OPS8, 41).
 * Afirma las formas EXACTAS de `provider-sync` (`{ data: SyncResult }`,
 * `{ skipped: "in_progress" }`, `{ data: { status: "failed" } }`) y de
 * `provider-tick` (`{ data: ProviderTickResult }`, `{ skipped: "locked" }`), y
 * que el `successShape` del registro coincide con las llaves reales. Sin red:
 * sin `ZONAMOVIE_*` el cliente falla cerrado antes de cualquier request.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { POST as syncPost } from "../../src/app/api/internal/jobs/provider-sync/route.ts";
import { POST as tickPost } from "../../src/app/api/internal/jobs/provider-tick/route.ts";
import { TICK_REGISTRY, type ActiveTick, type TickEntry } from "../../src/lib/ops/tick-registry.ts";
import { __endPoolForTests } from "../../src/lib/db/pool.ts";

process.env.PLAYNEX_DB_HARNESS = "1";

const PROVIDER = "hexz";
const hasDb = isHappyPathAvailable();

let pool: Pool | null = null;

function entry(id: string): ActiveTick {
  const found = (TICK_REGISTRY as readonly TickEntry[]).find((tick) => tick.id === id);
  assert.ok(found && found.status === "active", id);
  return found;
}

function keys(shape: Record<string, unknown>): string[] {
  return Object.keys(shape).sort();
}

function sortedKeys(value: object): string[] {
  return Object.keys(value).sort();
}

before(async () => {
  if (!hasDb) return;
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  process.env.DATABASE_URL = url;
  process.env.CRON_SECRET = "contract-secret";
  delete process.env.ZONAMOVIE_API_KEY;
  delete process.env.ZONAMOVIE_API_BASE_URL;
  delete process.env.HEXZ_API_KEY;
  delete process.env.HEXZ_API_BASE_URL;
  pool = await openHarnessPool(url);
  await pool.query(`DELETE FROM provider_accounts WHERE provider = $1`, [PROVIDER]);
  await pool.query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, credits_usd_rate,
        balance_amount, low_balance_threshold)
     VALUES ($1, 'Contrato', true, 'CREDITS', 1, 100, 0)`,
    [PROVIDER],
  );
});

after(async () => {
  if (pool) {
    await pool.query(`DELETE FROM provider_accounts WHERE provider = $1`, [PROVIDER]);
    await pool.end();
  }
  delete process.env.DATABASE_URL;
  delete process.env.CRON_SECRET;
  delete process.env.CRON_SECRET_PREVIOUS;
  delete process.env.PLAYNEX_DB_HARNESS;
  await __endPoolForTests();
});

function request(path: string, query = ""): Request {
  return new Request(`http://localhost${path}${query}`, {
    method: "POST",
    headers: { authorization: "Bearer contract-secret" },
  });
}

async function holdLock(provider: string, scope: "tick" | "sync"): Promise<PoolClient> {
  assert.ok(pool);
  const connection = await pool.connect();
  const got = await connection.query<{ got: boolean }>(
    `SELECT pg_try_advisory_lock(hashtext($1)) AS got`,
    [`${provider}:${scope}`],
  );
  assert.equal(got.rows[0]?.got, true);
  return connection;
}

async function releaseLock(connection: PoolClient, provider: string, scope: "tick" | "sync") {
  await connection.query(`SELECT pg_advisory_unlock(hashtext($1))`, [`${provider}:${scope}`]);
  connection.release();
}

test("AC-OPS41: reserved vacío en el registro", () => {
  const reserved = (TICK_REGISTRY as readonly TickEntry[]).filter(
    (tick) => tick.status === "reserved",
  );
  assert.equal(reserved.length, 0);
});

test("AC-OPS8: sync sin cuenta ⇒ { data: SyncResult } con las llaves del registro", { skip: !hasDb }, async () => {
  delete process.env.ZONAMOVIE_API_KEY;
  delete process.env.ZONAMOVIE_API_BASE_URL;
  delete process.env.HEXZ_API_KEY;
  delete process.env.HEXZ_API_BASE_URL;
  const res = await syncPost(request("/api/internal/jobs/provider-sync"));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(Object.keys(body), ["data"]);
  assert.deepEqual(sortedKeys(body.data), keys(entry("provider-sync").successShape));
  assert.equal(body.data.status, "skipped");
  assert.equal(body.data.reason, "not_configured");
});

test("AC-OPS8: sync con cuenta y proveedor caído ⇒ { data: { status: 'failed' } }", { skip: !hasDb }, async () => {
  delete process.env.ZONAMOVIE_API_KEY;
  delete process.env.ZONAMOVIE_API_BASE_URL;
  delete process.env.HEXZ_API_KEY;
  delete process.env.HEXZ_API_BASE_URL;
  const res = await syncPost(request("/api/internal/jobs/provider-sync", `?provider=${PROVIDER}`));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(Object.keys(body), ["data"]);
  assert.deepEqual(sortedKeys(body.data), keys(entry("provider-sync").successShape));
  assert.equal(body.data.status, "failed");
  assert.equal(typeof body.data.error, "string");
});

test("AC-OPS8: sync con lock tomado ⇒ { skipped: 'in_progress' } exacto", { skip: !hasDb }, async () => {
  const holder = await holdLock(PROVIDER, "sync");
  try {
    const res = await syncPost(
      request("/api/internal/jobs/provider-sync", `?provider=${PROVIDER}`),
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, { skipped: "in_progress" });
  } finally {
    await releaseLock(holder, PROVIDER, "sync");
  }
});

test("AC-OPS8/41: tick ⇒ { data: ProviderTickResult } con las llaves del registro", { skip: !hasDb }, async () => {
  const res = await tickPost(request("/api/internal/jobs/provider-tick", `?provider=${PROVIDER}`));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(Object.keys(body), ["data"]);
  const shape = entry("provider-tick").successShape;
  assert.deepEqual(sortedKeys(body.data), keys(shape));
  assert.equal(body.data.provider, PROVIDER);
  assert.equal(body.data.locked, true);
  assert.ok(body.data.retry);
  const retryShape = (shape as Record<string, unknown>).retry;
  assert.ok(retryShape && typeof retryShape === "object");
  assert.deepEqual(sortedKeys(body.data.retry), keys(retryShape as Record<string, unknown>));
});

test("AC-OPS8: tick con lock tomado ⇒ { skipped: 'locked' } exacto", { skip: !hasDb }, async () => {
  const holder = await holdLock(PROVIDER, "tick");
  try {
    const res = await tickPost(
      request("/api/internal/jobs/provider-tick", `?provider=${PROVIDER}`),
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, { skipped: "locked" });
  } finally {
    await releaseLock(holder, PROVIDER, "tick");
  }
});
