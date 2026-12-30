/**
 * AC-SYNC-2 / AC-SYNC-4 — due-check del sync contra la BD de test (gated sin
 * DATABASE_URL_TEST). Reloj congelado: 29 min no llama al proveedor, 30 sí; un
 * fallo no actualiza `last_ok`; un proveedor deshabilitado no se llama.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { runProviderSync } from "../../src/features/vemper/application/sync-catalog.ts";
import type { CentralOneClient } from "../../src/features/vemper/ports/centralone-client.ts";
import type { ProviderCall } from "../../src/features/vemper/domain/error-classification.ts";

const hasDb = isHappyPathAvailable();
const PROVIDER = "centralone";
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

after(async () => {
  if (sharedPool) await sharedPool.end();
});

const ok = (body: unknown): ProviderCall<unknown> => ({ ok: true, status: 200, body });

/** Cliente que cuenta llamadas: si el due-check corta, no hay ninguna. */
function countingClient(): {
  client: Pick<CentralOneClient, "listCatalog" | "getBalance">;
  calls: () => number;
} {
  let calls = 0;
  const count = () => {
    calls += 1;
    return calls;
  };
  return {
    calls: () => calls,
    client: {
      getBalance: async () => {
        count();
        return ok({ balance: 1 });
      },
      listCatalog: async () => {
        count();
        return ok({ items: [] });
      },
    },
  };
}

async function cleanup(c: Pool, provider: string): Promise<void> {
  await c.query(`DELETE FROM provider_sync_runs WHERE provider = $1`, [provider]);
  await c.query(`DELETE FROM provider_variants WHERE provider = $1`, [provider]);
  await c.query(`DELETE FROM provider_categories WHERE provider = $1`, [provider]).catch(() => undefined);
  await c.query(`DELETE FROM provider_accounts WHERE provider = $1`, [provider]);
}

async function seedAccount(
  c: Pool,
  provider: string,
  options: { enabled?: boolean; interval?: number } = {},
): Promise<void> {
  await c.query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, sync_interval_minutes)
     VALUES ($1, $1, $2, 'USD', $3)
     ON CONFLICT (provider) DO UPDATE
       SET enabled = EXCLUDED.enabled, sync_interval_minutes = EXCLUDED.sync_interval_minutes`,
    [provider, options.enabled ?? true, options.interval ?? 30],
  );
}

async function seedOkRun(c: Pool, provider: string, finishedAt: Date): Promise<void> {
  await c.query(
    `INSERT INTO provider_sync_runs (provider, status, started_at, finished_at)
     VALUES ($1, 'ok', $2, $2)`,
    [provider, finishedAt],
  );
}

test("AC-SYNC-2: a los 29 min no hay request; a los 30 sí", { skip: !hasDb }, async () => {
  const provider = PROVIDER;
  const c = await db();
  try {
    await cleanup(c, provider);
    await seedAccount(c, provider, { interval: 30 });
    const lastOk = new Date("2026-12-12T10:00:00.000Z");
    await seedOkRun(c, provider, lastOk);

    const beforeTake = countingClient();
    const skipped = await runProviderSync({
      pool: c,
      client: beforeTake.client,
      provider,
      correlationId: "test-due-1",
      now: () => new Date(lastOk.getTime() + 29 * 60_000),
    });
    assert.equal(skipped.status, "skipped");
    assert.equal(skipped.reason, "not_due");
    assert.equal(beforeTake.calls(), 0);

    const afterTake = countingClient();
    const ran = await runProviderSync({
      pool: c,
      client: afterTake.client,
      provider,
      correlationId: "test-due-2",
      now: () => new Date(lastOk.getTime() + 30 * 60_000),
    });
    assert.equal(ran.status, "ok", ran.error ?? "");
    assert.ok(afterTake.calls() > 0);
  } finally {
    await cleanup(c, provider);
  }
});

test("AC-SYNC-2: intervalo 8 h no dispara a los 7 h 59", { skip: !hasDb }, async () => {
  const provider = PROVIDER;
  const c = await db();
  try {
    await cleanup(c, provider);
    await seedAccount(c, provider, { interval: 480 });
    const lastOk = new Date("2026-12-12T10:00:00.000Z");
    await seedOkRun(c, provider, lastOk);

    const fake = countingClient();
    const result = await runProviderSync({
      pool: c,
      client: fake.client,
      provider,
      correlationId: "test-due-3",
      now: () => new Date(lastOk.getTime() + 479 * 60_000),
    });
    assert.equal(result.reason, "not_due");
    assert.equal(fake.calls(), 0);

    const forced = countingClient();
    const ran = await runProviderSync({
      pool: c,
      client: forced.client,
      provider,
      correlationId: "test-due-4",
      forced: true,
      now: () => new Date(lastOk.getTime() + 479 * 60_000),
    });
    assert.equal(ran.status, "ok", ran.error ?? "");
  } finally {
    await cleanup(c, provider);
  }
});

test("AC-SYNC-4: un sync fallido no actualiza last_ok", { skip: !hasDb }, async () => {
  const provider = PROVIDER;
  const c = await db();
  try {
    await cleanup(c, provider);
    await seedAccount(c, provider, { interval: 30 });
    const lastOk = new Date("2026-12-12T10:00:00.000Z");
    await seedOkRun(c, provider, lastOk);

    const failing: Pick<CentralOneClient, "listCatalog" | "getBalance"> = {
      getBalance: async () => ({
        ok: false,
        kind: "transient",
        status: 500,
        detail: null,
        retryAfterMs: null,
      }),
      listCatalog: async () => ({
        ok: false,
        kind: "transient",
        status: 500,
        detail: null,
        retryAfterMs: null,
      }),
    };
    const failed = await runProviderSync({
      pool: c,
      client: failing,
      provider,
      correlationId: "test-due-5",
      now: () => new Date(lastOk.getTime() + 30 * 60_000),
    });
    assert.equal(failed.status, "failed");

    const runs = await c.query<{ status: string; finished_at: string | null }>(
      `SELECT status, finished_at FROM provider_sync_runs WHERE provider = $1 ORDER BY started_at, id`,
      [provider],
    );
    assert.deepEqual(
      runs.rows.map((row) => row.status),
      ["ok", "failed"],
    );
    const lastOkRow = await c.query<{ finished_at: string }>(
      `SELECT finished_at FROM provider_sync_runs
       WHERE provider = $1 AND status = 'ok' ORDER BY finished_at DESC LIMIT 1`,
      [provider],
    );
    assert.equal(new Date(lastOkRow.rows[0].finished_at).getTime(), lastOk.getTime());
  } finally {
    await cleanup(c, provider);
  }
});

test("AC-SYNC-3: proveedor deshabilitado no llama al proveedor", { skip: !hasDb }, async () => {
  const provider = PROVIDER;
  const c = await db();
  try {
    await cleanup(c, provider);
    await seedAccount(c, provider, { enabled: false });
    const fake = countingClient();
    const result = await runProviderSync({
      pool: c,
      client: fake.client,
      provider,
      correlationId: "test-due-6",
    });
    assert.equal(result.status, "skipped");
    assert.equal(result.reason, "disabled");
    assert.equal(fake.calls(), 0);
  } finally {
    await cleanup(c, provider);
  }
});

test("S6: proveedor USD desconocido falla de forma controlada (no se despacha por moneda)", { skip: !hasDb }, async () => {
  const provider = `usd_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
  const c = await db();
  try {
    await cleanup(c, provider);
    await seedAccount(c, provider, { interval: 30 });
    const fake = countingClient();
    const result = await runProviderSync({
      pool: c,
      client: fake.client,
      provider,
      correlationId: "test-due-unknown",
    });
    assert.equal(result.status, "failed");
    assert.equal(fake.calls(), 0);
  } finally {
    await cleanup(c, provider);
  }
});
