/**
 * AC-CAT-5 (D-2) — auto-import de ítems nuevos posteriores al baseline contra
 * la BD de test. El primer sync ok no importa; el siguiente crea oculto y
 * `is_new`, y los syncs posteriores no duplican.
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
import type { VemperClient } from "../../src/features/vemper/ports/vemper-client.ts";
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

function newProvider(): string {
  return `vauto_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
}

async function seedAccount(c: Pool, provider: string): Promise<void> {
  await c.query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, balance_amount, low_balance_threshold,
        sync_interval_minutes, stale_after_intervals)
     VALUES ($1, $1, true, 'USD', 100, 5, 30, 3)`,
    [provider],
  );
}

async function cleanup(c: Pool, provider: string): Promise<void> {
  const products = await c.query<{ product_id: string }>(
    `SELECT DISTINCT v.product_id FROM product_variants v
     JOIN provider_variants pv ON pv.id = v.provider_variant_id WHERE pv.provider = $1`,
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
  await c.query(`DELETE FROM provider_accounts WHERE provider = $1`, [provider]);
}

const ok = (body: unknown): ProviderCall<unknown> => ({ ok: true, status: 200, body });

function fakeClient(products: Array<Record<string, unknown>>): Pick<VemperClient, "listProducts" | "getBalance" | "listCategories"> {
  return {
    getBalance: async () => ok({ balance: 100 }),
    listCategories: async () => ok([]),
    listProducts: async () =>
      ok({ products, pagination: { total: products.length, page: 1, limit: 100, totalPages: 1 } }),
  };
}

function vemperProduct(input: { id: string; priceId: string; price: number }): Record<string, unknown> {
  return {
    id: input.id,
    title: `Producto ${input.id}`,
    description: "desc",
    redeem: "canje",
    images: { square: "https://cdn.example/x.png" },
    additional_fields_required: { player_id: { required: true } },
    prices: [{ id: input.priceId, name: `P ${input.priceId}`, price: input.price, stock: 10 }],
  };
}

test("AC-CAT-5: el primer sync es baseline y no importa; el siguiente crea oculto y no duplica", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    const first = await runProviderSync({
      pool: c,
      client: fakeClient([vemperProduct({ id: "prod-1", priceId: "price-1", price: 2 })]),
      provider,
      correlationId: "test-auto-1",
    });
    assert.equal(first.status, "ok", first.error ?? "");

    const afterBaseline = await c.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM product_variants v
       JOIN provider_variants pv ON pv.id = v.provider_variant_id WHERE pv.provider = $1`,
      [provider],
    );
    assert.equal(afterBaseline.rows[0].count, "0");

    const second = await runProviderSync({
      pool: c,
      client: fakeClient([
        vemperProduct({ id: "prod-1", priceId: "price-1", price: 2 }),
        vemperProduct({ id: "prod-2", priceId: "price-2", price: 3 }),
      ]),
      provider,
      correlationId: "test-auto-2",
      forced: true,
    });
    assert.equal(second.status, "ok", second.error ?? "");

    const imported = await c.query<{ status: string; is_new: boolean }>(
      `SELECT p.status, p.is_new FROM product_variants v
       JOIN provider_variants pv ON pv.id = v.provider_variant_id
       JOIN products p ON p.id = v.product_id
       WHERE pv.provider = $1 AND pv.external_price_id = 'price-2'`,
      [provider],
    );
    assert.deepEqual(imported.rows, [{ status: "hidden", is_new: true }]);

    // Tercer sync con el mismo lote: no duplica.
    const third = await runProviderSync({
      pool: c,
      client: fakeClient([
        vemperProduct({ id: "prod-1", priceId: "price-1", price: 2 }),
        vemperProduct({ id: "prod-2", priceId: "price-2", price: 3 }),
      ]),
      provider,
      correlationId: "test-auto-3",
      forced: true,
    });
    assert.equal(third.status, "ok", third.error ?? "");
    const total = await c.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM product_variants v
       JOIN provider_variants pv ON pv.id = v.provider_variant_id WHERE pv.provider = $1`,
      [provider],
    );
    assert.equal(total.rows[0].count, "1");
    const audit = await c.query(
      `SELECT 1 FROM audit_log WHERE action = 'provider.products.auto_imported' AND entity_id = $1`,
      [provider],
    );
    assert.equal(audit.rowCount, 1);
  } finally {
    await cleanup(c, provider);
  }
});
