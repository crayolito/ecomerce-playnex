/**
 * Z2 — sync de catálogo en créditos contra `playnex_test` (gated sin DATABASE_URL_TEST).
 * Cubre AC-V2/V3/V4/V46, INV-6 (sin costo no se publica), INV-8 (el sync no publica)
 * e INV-9 (una corrida por intento). Cada test usa un proveedor propio y limpia.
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
} from "../../scripts/pg-test-harness.mjs";
import { runProviderSync } from "../../src/features/vemper/application/sync-catalog.ts";
import type { ZonaMovieClient } from "../../src/features/vemper/ports/zonamovie-client.ts";
import type { ProviderCall } from "../../src/features/vemper/domain/error-classification.ts";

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

after(async () => {
  if (sharedPool) await sharedPool.end();
});

const ok = (body: unknown): ProviderCall<unknown> => ({ ok: true, status: 200, body });
const fail = (
  kind: "business" | "rate_limited" | "transient" | "timeout" | "config",
  status: number | null = 500,
): ProviderCall<unknown> => ({ ok: false, kind, status, detail: null, retryAfterMs: null });

function fakeClient(input: {
  plans: ProviderCall<unknown>;
  credits: ProviderCall<unknown>;
}): Pick<ZonaMovieClient, "plans" | "credits"> {
  return {
    plans: async () => input.plans,
    credits: async () => input.credits,
  };
}

/** `provider_accounts_provider_check`: ^[a-z][a-z0-9_]{1,31}$ */
function newProvider(): string {
  return `zmt_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

async function seedAccount(
  c: Pool,
  provider: string,
  opts: { rate?: string; threshold?: string | null } = {},
): Promise<void> {
  await c.query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, credits_usd_rate,
        low_balance_threshold, sync_interval_minutes, stale_after_intervals,
        has_webhooks, idempotency_window_seconds)
     VALUES ($1, $1, true, 'CREDITS', $2, $3, 30, 3, false, 600)`,
    [provider, opts.rate ?? "0.010000", opts.threshold ?? null],
  );
}

async function seedLinkedVariant(
  c: Pool,
  provider: string,
  externalPriceId: string,
  opts: { enabled?: boolean; productStatus?: string } = {},
): Promise<string> {
  const providerVariantId = randomUUID();
  await c.query(
    `INSERT INTO provider_variants (id, provider, external_price_id, cost, is_active)
     VALUES ($1, $2, $3, 1, true)`,
    [providerVariantId, provider, externalPriceId],
  );
  const productId = randomUUID();
  await c.query(
    `INSERT INTO products (id, title, slug, status) VALUES ($1, $2, $3, $4)`,
    [productId, `P ${productId}`, `p-${productId}`, opts.productStatus ?? "hidden"],
  );
  const variantId = randomUUID();
  await c.query(
    `INSERT INTO product_variants
       (id, product_id, name, fulfillment_type, provider_variant_id, price_mode,
        list_price, is_enabled)
     VALUES ($1, $2, 'v', 'provider_code', $3, 'fixed', 10, $4)`,
    [variantId, productId, providerVariantId, opts.enabled ?? false],
  );
  return variantId;
}

async function cleanup(provider: string): Promise<void> {
  const c = await db();
  try {
    await c.query(`BEGIN`);
    const products = await c.query<{ product_id: string }>(
      `SELECT DISTINCT v.product_id
       FROM product_variants v JOIN provider_variants pv ON pv.id = v.provider_variant_id
       WHERE pv.provider = $1`,
      [provider],
    );
    await c.query(
      `DELETE FROM product_variants v USING provider_variants pv
       WHERE v.provider_variant_id = pv.id AND pv.provider = $1`,
      [provider],
    );
    for (const row of products.rows) {
      await c.query(`DELETE FROM products WHERE id = $1`, [row.product_id]);
    }
    await c.query(`DELETE FROM provider_sync_runs WHERE provider = $1`, [provider]);
    await c.query(`DELETE FROM provider_variants WHERE provider = $1`, [provider]);
    // `audit_log` es append-only (trigger): las alertas del test quedan, con un
    // `entity_id` único por corrida y sin dato de cliente.
    await c.query(`DELETE FROM provider_accounts WHERE provider = $1`, [provider]);
    await c.query(`COMMIT`);
  } catch (error) {
    await c.query(`ROLLBACK`).catch(() => undefined);
    throw error;
  }
}

const PLANS = {
  data: [
    { id: 101, name: "ZM 1M", credit_cost: 10, is_active: true },
    { id: 102, name: "ZM 3M", credit_cost: 25, is_active: true },
    { id: 103, name: "ZM TRIAL", credit_cost: 1, plan_type: "trial" },
  ],
};

test("sync ok escribe el espejo con costo derivado y no publica", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    const linked = await seedLinkedVariant(c, provider, "101", { enabled: false });
    await c.query(
      `UPDATE product_variants
          SET name = 'Nombre admin', position = 42,
              input_schema = $2::jsonb
        WHERE id = $1`,
      [
        linked,
        JSON.stringify([{ key: "admin_field", label: "Campo admin", required: true, type: "text" }]),
      ],
    );

    const result = await runProviderSync({
      pool: c,
      client: fakeClient({ plans: ok(PLANS), credits: ok({ credit_balance: 100 }) }),
      provider,
      correlationId: "test-sync-1",
    });

    assert.equal(result.status, "ok", result.error ?? "");
    assert.equal(result.itemsSeen, 3);
    assert.equal(result.itemsChanged, 3);
    assert.equal(result.balance, 100);

    const rows = await c.query<{ external_price_id: string; cost: string }>(
      `SELECT external_price_id, cost FROM provider_variants
       WHERE provider = $1 ORDER BY external_price_id`,
      [provider],
    );
    assert.deepEqual(rows.rows.map((r) => r.external_price_id), ["101", "102", "103"]);
    assert.equal(rows.rows[0].cost, "0.1000");

    // INV-8: la variante vinculada sigue deshabilitada y el producto sigue oculto.
    const variant = await c.query<{
      name: string;
      position: number;
      is_enabled: boolean;
      input_schema: unknown;
      cost_amount: string;
    }>(
      `SELECT name, position, is_enabled, input_schema, cost_amount
         FROM product_variants WHERE id = $1`,
      [linked],
    );
    assert.equal(variant.rows[0].name, "Nombre admin");
    assert.equal(variant.rows[0].position, 42);
    assert.equal(variant.rows[0].is_enabled, false);
    assert.deepEqual(variant.rows[0].input_schema, [
      { key: "admin_field", label: "Campo admin", required: true, type: "text" },
    ]);
    assert.equal(variant.rows[0].cost_amount, "0.1000");

    const runs = await c.query<{ status: string }>(
      `SELECT status FROM provider_sync_runs WHERE provider = $1`,
      [provider],
    );
    assert.deepEqual(runs.rows.map((r) => r.status), ["ok"]);
  } finally {
    await cleanup(provider);
  }
});

test("plan sin costo derivable se omite (INV-6)", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    const result = await runProviderSync({
      pool: c,
      client: fakeClient({
        plans: ok({ data: [{ id: 201, name: "sin costo" }, { id: 202, name: "ok", credit_cost: 2 }] }),
        credits: ok({}),
      }),
      provider,
      correlationId: "test-sync-1b",
    });
    assert.equal(result.status, "ok", result.error ?? "");
    assert.equal(result.skippedPlans, 1);
    const rows = await c.query<{ external_price_id: string }>(
      `SELECT external_price_id FROM provider_variants WHERE provider = $1`,
      [provider],
    );
    assert.deepEqual(rows.rows.map((r) => r.external_price_id), ["202"]);
  } finally {
    await cleanup(provider);
  }
});

test("/plans caído deja el espejo intacto y registra el fallo", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    const result = await runProviderSync({
      pool: c,
      client: fakeClient({ plans: fail("business", 400), credits: ok({ credit_balance: 5 }) }),
      provider,
      correlationId: "test-sync-2",
    });
    assert.equal(result.status, "failed");
    const rows = await c.query(`SELECT 1 FROM provider_variants WHERE provider = $1`, [provider]);
    assert.equal(rows.rowCount, 0);
    const audit = await c.query<{ action: string }>(
      `SELECT action FROM audit_log WHERE entity_id = $1`,
      [provider],
    );
    assert.deepEqual(audit.rows.map((r) => r.action), ["provider.sync.failed"]);
  } finally {
    await cleanup(provider);
  }
});

test("/credits caído persiste saldo desconocido (null), no cero", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    const result = await runProviderSync({
      pool: c,
      client: fakeClient({ plans: ok(PLANS), credits: fail("transient", 503) }),
      provider,
      correlationId: "test-sync-3",
    });
    assert.equal(result.status, "ok", result.error ?? "");
    assert.equal(result.balance, null);
    const account = await c.query<{ balance_amount: string | null }>(
      `SELECT balance_amount FROM provider_accounts WHERE provider = $1`,
      [provider],
    );
    assert.equal(account.rows[0].balance_amount, null);
  } finally {
    await cleanup(provider);
  }
});

test("saldo bajo umbral emite provider.balance.low una sola vez", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider, { threshold: "50" });
    const deps = {
      pool: c,
      client: fakeClient({ plans: ok(PLANS), credits: ok({ credit_balance: 30 }) }),
      provider,
      correlationId: "test-sync-4",
    };
    await runProviderSync(deps);
    await runProviderSync({ ...deps, correlationId: "test-sync-4b" });
    const audit = await c.query(
      `SELECT 1 FROM audit_log WHERE action = 'provider.balance.low' AND entity_id = $1`,
      [provider],
    );
    assert.equal(audit.rowCount, 1);
  } finally {
    await cleanup(provider);
  }
});

test("sin cuenta configurada no hace nada", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const result = await runProviderSync({
    pool: await db(),
    client: fakeClient({ plans: ok(PLANS), credits: ok({}) }),
    provider,
    correlationId: "test-sync-5",
  });
  assert.equal(result.status, "skipped");
  assert.equal(result.reason, "not_configured");
});

test("un sync concurrente se saltea por advisory lock", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  const blocker: PoolClient = await c.connect();
  try {
    await seedAccount(c, provider);
    await blocker.query(`SELECT pg_advisory_lock(hashtext($1))`, [`${provider}:sync`]);
    const result = await runProviderSync({
      pool: c,
      client: fakeClient({ plans: ok(PLANS), credits: ok({ credit_balance: 1 }) }),
      provider,
      correlationId: "test-sync-6",
    });
    assert.equal(result.status, "skipped");
    assert.equal(result.reason, "in_progress");
  } finally {
    await blocker.query(`SELECT pg_advisory_unlock(hashtext($1))`, [`${provider}:sync`]);
    blocker.release();
    await cleanup(provider);
  }
});
