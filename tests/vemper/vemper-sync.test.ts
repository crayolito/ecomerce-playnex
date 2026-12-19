/**
 * U3 rama Vemper — sync de catálogo USD + saldo contra `playnex_vemper_test`
 * (gated sin DATABASE_URL_TEST). Cubre AC-V5/V6/V7/V8/V9 (espejo, paginación,
 * saldo) e INV-6 (sin costo no se publica) / INV-8 (el sync nunca publica).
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

const ok = (body: unknown): ProviderCall<unknown> => ({ ok: true, status: 200, body });
const fail = (kind: string, status: number | null = 500): ProviderCall<unknown> => ({
  ok: false,
  kind: kind as "business" | "rate_limited" | "transient" | "timeout" | "config",
  status,
  detail: null,
  retryAfterMs: null,
});

function fakeClient(input: {
  productsPages: ProviderCall<unknown>[];
  balance: ProviderCall<unknown>;
  categories?: ProviderCall<unknown>;
}): Pick<VemperClient, "listProducts" | "getBalance" | "listCategories"> {
  let page = 0;
  return {
    listProducts: async () => input.productsPages[Math.min(page++, input.productsPages.length - 1)]!,
    getBalance: async () => input.balance,
    listCategories: async () => input.categories ?? ok([]),
  };
}

function product(body: {
  id: string;
  title: string;
  prices: Array<{ id: string; name?: string; price?: number; stock?: number | null }>;
}): Record<string, unknown> {
  return {
    id: body.id,
    title: body.title,
    description: "desc",
    images: { square: "https://cdn.example/img.png" },
    additional_fields_required: { player_id: { required: true } },
    prices: body.prices.map((p) => {
      const record: Record<string, unknown> = { id: p.id, name: p.name ?? body.title };
      if (p.price !== undefined) record.price = p.price;
      if (p.stock !== undefined) record.stock = p.stock;
      return record;
    }),
  };
}

function page(products: Array<Record<string, unknown>>, totalPages: number): Record<string, unknown> {
  return { products, pagination: { total: products.length, page: 1, limit: 100, totalPages } };
}

/** `provider_accounts_provider_check`: ^[a-z][a-z0-9_]{1,31}$ */
function newProvider(): string {
  return `vmp_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

async function seedAccount(c: Pool, provider: string, opts: { threshold?: string | null } = {}): Promise<void> {
  await c.query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, credits_usd_rate,
        low_balance_threshold, sync_interval_minutes, stale_after_intervals,
        has_webhooks, idempotency_window_seconds)
     VALUES ($1, $1, true, 'USD', NULL, $2, 30, 3, true, NULL)`,
    [provider, opts.threshold ?? null],
  );
}

async function seedLinkedVariant(c: Pool, provider: string, externalPriceId: string): Promise<string> {
  const providerVariantId = randomUUID();
  await c.query(
    `INSERT INTO provider_variants (id, provider, external_price_id, cost, is_active)
     VALUES ($1, $2, $3, 1, true)`,
    [providerVariantId, provider, externalPriceId],
  );
  const productId = randomUUID();
  await c.query(
    `INSERT INTO products (id, title, slug, status) VALUES ($1, $2, $3, 'hidden')`,
    [productId, `P ${productId}`, `p-${productId}`],
  );
  const variantId = randomUUID();
  await c.query(
    `INSERT INTO product_variants
       (id, product_id, name, fulfillment_type, provider_variant_id, price_mode,
        list_price, is_enabled)
     VALUES ($1, $2, 'v', 'provider_code', $3, 'fixed', 10, false)`,
    [variantId, productId, providerVariantId],
  );
  return variantId;
}

async function cleanup(c: Pool, provider: string): Promise<void> {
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
    await c.query(`DELETE FROM provider_accounts WHERE provider = $1`, [provider]);
    await c.query(`COMMIT`);
  } catch (error) {
    await c.query(`ROLLBACK`).catch(() => undefined);
    throw error;
  }
}

test("sync ok: espejo paginado con costo USD, saldo y corrida ok", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    const linked = await seedLinkedVariant(c, provider, "price-1");

    const result = await runProviderSync({
      pool: c,
      client: fakeClient({
        productsPages: [
          ok(
            page(
              [
                product({ id: "prod-1", title: "Gift 100", prices: [{ id: "price-1", price: 1.9, stock: 1179 }] }),
                product({ id: "prod-2", title: "Gift 500", prices: [{ id: "price-2", price: 7.5, stock: null }] }),
                product({ id: "prod-3", title: "Sin costo", prices: [{ id: "price-3" }] }),
              ],
              1,
            ),
          ),
        ],
        balance: ok({ balance: 0.49 }),
      }),
      provider,
      correlationId: "test-vsync-1",
    });

    assert.equal(result.status, "ok", result.error ?? "");
    assert.equal(result.itemsSeen, 3);
    assert.equal(result.itemsChanged, 2);
    assert.equal(result.skippedPlans, 1);
    assert.equal(result.balance, 0.49);

    const rows = await c.query<{ external_price_id: string; cost: string; stock: number | null; is_active: boolean }>(
      `SELECT external_price_id, cost, stock, is_active FROM provider_variants
       WHERE provider = $1 ORDER BY external_price_id`,
      [provider],
    );
    assert.deepEqual(rows.rows.map((r) => r.external_price_id), ["price-1", "price-2"]);
    assert.equal(rows.rows[0].cost, "1.9000");
    assert.equal(rows.rows[0].stock, 1179);
    assert.equal(rows.rows[0].is_active, true);
    // §4.3: stock null = ilimitado, activo.
    assert.equal(rows.rows[1].is_active, true);

    // INV-8: la variante vinculada NO se habilita, sólo su costo se propaga.
    const variant = await c.query<{ is_enabled: boolean; cost_amount: string; cost_currency: string }>(
      `SELECT is_enabled, cost_amount, cost_currency FROM product_variants WHERE id = $1`,
      [linked],
    );
    assert.equal(variant.rows[0].is_enabled, false);
    assert.equal(variant.rows[0].cost_amount, "1.9000");
    assert.equal(variant.rows[0].cost_currency, "USD");

    const runs = await c.query<{ status: string; items_seen: number; balance: string }>(
      `SELECT status, items_seen, balance FROM provider_sync_runs WHERE provider = $1`,
      [provider],
    );
    assert.equal(runs.rows.length, 1);
    assert.equal(runs.rows[0].status, "ok");
    assert.equal(runs.rows[0].items_seen, 3);
    assert.equal(runs.rows[0].balance, "0.49");
  } finally {
    await cleanup(c, provider);
  }
});

test("precio con stock 0 queda inactivo en el espejo", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    const result = await runProviderSync({
      pool: c,
      client: fakeClient({
        productsPages: [
          ok(page([product({ id: "p1", title: "Agotado", prices: [{ id: "pr0", price: 2, stock: 0 }] })], 1)),
        ],
        balance: ok({ balance: 0 }),
      }),
      provider,
      correlationId: "test-vsync-2",
    });
    assert.equal(result.status, "ok", result.error ?? "");
    const row = await c.query<{ is_active: boolean; stock: number }>(
      `SELECT is_active, stock FROM provider_variants WHERE provider = $1`,
      [provider],
    );
    assert.equal(row.rows[0].is_active, false);
    assert.equal(row.rows[0].stock, 0);
  } finally {
    await cleanup(c, provider);
  }
});

test("segunda página paginada: se suman productos y no se pierden", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    const first = page(
      [product({ id: "p1", title: "A", prices: [{ id: "pa", price: 1 }] })],
      2,
    );
    const second = {
      products: [product({ id: "p2", title: "B", prices: [{ id: "pb", price: 2 }] })],
      pagination: { total: 2, page: 2, limit: 100, totalPages: 2 },
    };
    const result = await runProviderSync({
      pool: c,
      client: fakeClient({ productsPages: [ok(first), ok(second)], balance: ok({ balance: 9 }) }),
      provider,
      correlationId: "test-vsync-3",
    });
    assert.equal(result.status, "ok", result.error ?? "");
    assert.equal(result.itemsSeen, 2);
    assert.equal(result.itemsChanged, 2);
    const rows = await c.query<{ external_price_id: string }>(
      `SELECT external_price_id FROM provider_variants WHERE provider = $1 ORDER BY external_price_id`,
      [provider],
    );
    assert.deepEqual(rows.rows.map((r) => r.external_price_id), ["pa", "pb"]);
  } finally {
    await cleanup(c, provider);
  }
});

test("/products caído: sync fallido, espejo intacto y corrida failed", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    await seedLinkedVariant(c, provider, "pre");
    const before = await c.query<{ external_price_id: string }>(
      `SELECT external_price_id FROM provider_variants WHERE provider = $1`,
      [provider],
    );
    const result = await runProviderSync({
      pool: c,
      client: fakeClient({ productsPages: [fail("transient", 503)], balance: ok({ balance: 1 }) }),
      provider,
      correlationId: "test-vsync-4",
    });
    assert.equal(result.status, "failed");
    const afterRows = await c.query<{ external_price_id: string }>(
      `SELECT external_price_id FROM provider_variants WHERE provider = $1`,
      [provider],
    );
    assert.deepEqual(afterRows.rows.map((r) => r.external_price_id), before.rows.map((r) => r.external_price_id));
    const runs = await c.query<{ status: string; error: string | null }>(
      `SELECT status, error FROM provider_sync_runs WHERE provider = $1`,
      [provider],
    );
    assert.equal(runs.rows.length, 1);
    assert.equal(runs.rows[0].status, "failed");
    assert.match(runs.rows[0].error ?? "", /GET \/products/);
    const audit = await c.query<{ action: string }>(
      `SELECT action FROM audit_log WHERE entity_id = $1`,
      [provider],
    );
    assert.deepEqual(audit.rows.map((r) => r.action), ["provider.sync.failed"]);
  } finally {
    await cleanup(c, provider);
  }
});

test("/balance caído: sync ok con saldo null (desconocido ≠ cero)", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    const result = await runProviderSync({
      pool: c,
      client: fakeClient({
        productsPages: [ok(page([product({ id: "p1", title: "A", prices: [{ id: "pa", price: 1 }] })], 1))],
        balance: fail("transient", 503),
      }),
      provider,
      correlationId: "test-vsync-5",
    });
    assert.equal(result.status, "ok", result.error ?? "");
    assert.equal(result.balance, null);
    const account = await c.query<{ balance_amount: string | null }>(
      `SELECT balance_amount FROM provider_accounts WHERE provider = $1`,
      [provider],
    );
    assert.equal(account.rows[0].balance_amount, null);
  } finally {
    await cleanup(c, provider);
  }
});

test("saldo bajo umbral: provider.balance.low deduplicada en la ventana", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider, { threshold: "10" });
    const deps = {
      pool: c,
      client: fakeClient({
        productsPages: [ok(page([product({ id: "p1", title: "A", prices: [{ id: "pa", price: 1 }] })], 1))],
        balance: ok({ balance: 4.9 }),
      }),
      provider,
      correlationId: "test-vsync-6",
    };
    await runProviderSync(deps);
    // Segundo intento dentro de la ventana: forzado para saltar el due-check (AC-SYNC-2).
    await runProviderSync({ ...deps, correlationId: "test-vsync-6b", forced: true });
    const audit = await c.query(
      `SELECT 1 FROM audit_log WHERE action = 'provider.balance.low' AND entity_id = $1`,
      [provider],
    );
    assert.equal(audit.rowCount, 1);
    const account = await c.query<{ low_balance_alerted_at: string | null }>(
      `SELECT low_balance_alerted_at FROM provider_accounts WHERE provider = $1`,
      [provider],
    );
    assert.ok(account.rows[0].low_balance_alerted_at);
  } finally {
    await cleanup(c, provider);
  }
});

test("producto desaparecido del catálogo: missing_since marcado, no borrado", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    await seedLinkedVariant(c, provider, "pre");
    const result = await runProviderSync({
      pool: c,
      client: fakeClient({
        productsPages: [ok(page([product({ id: "p1", title: "A", prices: [{ id: "pa", price: 1 }] })], 1))],
        balance: ok({ balance: 3 }),
      }),
      provider,
      correlationId: "test-vsync-7",
    });
    assert.equal(result.status, "ok", result.error ?? "");
    assert.equal(result.missing, 1);
    const row = await c.query<{ missing_since: string | null }>(
      `SELECT missing_since FROM provider_variants WHERE provider = $1 AND external_price_id = 'pre'`,
      [provider],
    );
    assert.ok(row.rows[0].missing_since);
  } finally {
    await cleanup(c, provider);
  }
});

test("sync invokes provider image ingestion only after the mirror commit", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const externalProductId = `product-${randomUUID()}`;
  const c = await db();
  let ingestionCalled = false;
  let receivedBudgetMs = -1;
  let monotonic = 0;
  try {
    await seedAccount(c, provider);
    const result = await runProviderSync({
      pool: c,
      client: fakeClient({
        productsPages: [ok(page([product({
          id: externalProductId,
          title: "Image product",
          prices: [{ id: `price-${randomUUID()}`, price: 2 }],
        })], 1))],
        balance: ok({ balance: 3 }),
      }),
      provider,
      correlationId: "test-vsync-image-ingestion",
      monotonicNow: () => {
        monotonic += 100;
        return monotonic;
      },
      imageIngestor: async (_connection, actualProvider, options) => {
        assert.equal(actualProvider, provider);
        const visible = await c.query(
          `SELECT 1 FROM provider_variants WHERE provider = $1 AND external_product_id = $2`,
          [provider, externalProductId],
        );
        assert.equal(visible.rowCount, 1, "mirror row is visible from another connection");
        ingestionCalled = true;
        receivedBudgetMs = options.budgetMs;
        return { processed: 0 };
      },
    });

    assert.equal(result.status, "ok", result.error ?? "");
    assert.equal(ingestionCalled, true);
    assert.ok(receivedBudgetMs > 0 && receivedBudgetMs <= 25_000);
  } finally {
    await cleanup(c, provider);
  }
});

test("sin cuenta configurada: skipped not_configured", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const result = await runProviderSync({
    pool: await db(),
    client: fakeClient({ productsPages: [ok(page([], 1))], balance: ok({ balance: 1 }) }),
    provider,
    correlationId: "test-vsync-8",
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
      client: fakeClient({ productsPages: [ok(page([], 1))], balance: ok({ balance: 1 }) }),
      provider,
      correlationId: "test-vsync-9",
    });
    assert.equal(result.status, "skipped");
    assert.equal(result.reason, "in_progress");
  } finally {
    await blocker.query(`SELECT pg_advisory_unlock(hashtext($1))`, [`${provider}:sync`]);
    blocker.release();
    await cleanup(c, provider);
  }
});
