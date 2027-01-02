/**
 * S1/S3 — lecturas reales por proveedor: productos comprados (ingresos, costo,
 * ganancia neta y fallos) y fallos acotados al proveedor (producto + sync).
 * Cada caso corre en una TX con ROLLBACK y siembra sus propios datos.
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
  getProviderDetail,
  normalizeProviderFilters,
  type ProviderDetailFilters,
} from "../../src/features/vemper/application/admin-provider-detail.ts";
import { loadProviderPurchases } from "../../src/features/vemper/data/provider-purchases.ts";
import { listFailedSyncRuns } from "../../src/features/vemper/data/provider-sync-runs.ts";
import { listProviderFailures } from "../../src/features/vemper/data/admin-failures.ts";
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

after(async () => {
  if (sharedPool) await sharedPool.end();
});

function savepointPool(c: PoolClient): AdminDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT provider_detail");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT provider_detail");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT provider_detail");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as unknown as AdminDeps["pool"];
}

async function adminDeps(client: PoolClient, session: SessionDTO): Promise<AdminDeps> {
  return {
    getSession: async () => session,
    getIp: async () => "127.0.0.1",
    pool: savepointPool(client),
    invalidate: () => undefined,
    securitySink: () => undefined,
  };
}

async function seedAdmin(client: PoolClient): Promise<SessionDTO> {
  const userId = randomUUID();
  await client.query(
    `INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`,
    [userId, `provider_${userId}@test.local`],
  );
  return {
    userId,
    email: `provider_${userId}@test.local`,
    role: "admin",
    emailVerified: true,
  } as SessionDTO;
}

async function seedProviderAccount(client: PoolClient, provider: string): Promise<void> {
  await client.query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, balance_amount, low_balance_threshold,
        sync_interval_minutes, stale_after_intervals)
     VALUES ($1, $2, true, 'USD', 25, 10, 30, 3)`,
    [provider, `Proveedor ${provider}`],
  );
}

async function seedVariant(
  client: PoolClient,
  title: string,
  variantName = "Estándar",
): Promise<{ variantId: string }> {
  const productId = randomUUID();
  const variantId = randomUUID();
  await client.query(
    `INSERT INTO products (id, slug, title, description, status)
     VALUES ($1, $2, $3, 'desc', 'active')`,
    [productId, `pp-${productId.slice(0, 8)}`, title],
  );
  await client.query(
    `INSERT INTO product_variants (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
     VALUES ($1, $2, $3, 'manual_chat', 'fixed', 10, true)`,
    [variantId, productId, variantName],
  );
  return { variantId };
}

type SeedOrderInput = {
  status?: string;
  currency?: "BOB" | "USD";
  fxRateToBob?: string;
};

async function seedOrder(
  client: PoolClient,
  input: SeedOrderInput = {},
): Promise<{ id: string; publicCode: string }> {
  const r = await client.query<{ id: string; public_code: string }>(
    `INSERT INTO orders (buyer_type, guest_email, price_audience, fx_rate_to_bob,
                         currency, status, needs_attention, subtotal, discount_total, total)
     VALUES ('guest', $1, 'client', $2::numeric, $3, $4, false, 100, 0, 100)
     RETURNING id, public_code`,
    [
      `guest-${randomUUID()}@test.local`,
      input.fxRateToBob ?? "6.96",
      input.currency ?? "BOB",
      input.status ?? "paid",
    ],
  );
  return { id: r.rows[0].id, publicCode: r.rows[0].public_code };
}

async function seedItem(
  client: PoolClient,
  input: {
    orderId: string;
    variantId: string;
    productTitle: string;
    variantName?: string;
    quantity: number;
    lineTotal: string;
    costBob?: string | null;
    fulfillmentStatus?: string;
  },
): Promise<string> {
  const r = await client.query<{ id: string }>(
    `INSERT INTO order_items (order_id, variant_id, product_title, variant_name, fulfillment_type,
                              quantity, list_price, unit_price, line_total, cost_bob, fulfillment_status)
     VALUES ($1, $2, $3, $4, 'provider_code', $5::int,
             round($6::numeric / $5::numeric, 2), round($6::numeric / $5::numeric, 2), $6::numeric,
             $7::numeric, $8)
     RETURNING id`,
    [
      input.orderId,
      input.variantId,
      input.productTitle,
      input.variantName ?? "Estándar",
      input.quantity,
      input.lineTotal,
      input.costBob ?? null,
      input.fulfillmentStatus ?? "pending",
    ],
  );
  return r.rows[0].id;
}

async function seedProviderOrder(
  client: PoolClient,
  input: {
    orderItemId: string;
    provider: string;
    status?: string;
    costTotalUsd?: string | null;
    lastError?: string | null;
    createdAt?: string;
    idempotencyKey?: string;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO provider_orders
       (order_item_id, provider, attempt_no, idempotency_key, status, cost_total_usd,
        last_error, created_at)
     VALUES ($1, $2, 1, $3, $4, $5::numeric, $6, COALESCE($7::timestamptz, now()))`,
    [
      input.orderItemId,
      input.provider,
      input.idempotencyKey ?? `idem-${randomUUID()}`,
      input.status ?? "completed",
      input.costTotalUsd ?? null,
      input.lastError ?? null,
      input.createdAt ?? null,
    ],
  );
}

function filters(tab: ProviderDetailFilters["tab"], page = 1): ProviderDetailFilters {
  return { ...normalizeProviderFilters({ tab }), purchasePage: page };
}

test("S3: productos comprados calcula ingreso Bs, costo del proveedor y ganancia neta sin duplicar reintentos", { skip: !hasDb }, async () => {
  await withTestTransaction(await db(), async (client) => {
    const provider = `pp_${randomUUID().replace(/-/g, "").slice(0, 8)}`;
    const otherProvider = `pp_${randomUUID().replace(/-/g, "").slice(0, 8)}`;
    const session = await seedAdmin(client);
    const deps = await adminDeps(client, session);
    await seedProviderAccount(client, provider);
    await seedProviderAccount(client, otherProvider);

    const variantA = await seedVariant(client, "Juego A");
    const variantB = await seedVariant(client, "Juego B");
    const order1 = await seedOrder(client, { currency: "BOB", fxRateToBob: "6.96" });
    const order2 = await seedOrder(client, { currency: "USD", fxRateToBob: "6.96" });

    // Ítem con dos intentos: falló y luego completed; solo cuenta el último.
    const itemA = await seedItem(client, {
      orderId: order1.id,
      variantId: variantA.variantId,
      productTitle: "Juego A",
      quantity: 2,
      lineTotal: "100.00",
      costBob: null,
      fulfillmentStatus: "delivered",
    });
    await seedProviderOrder(client, {
      orderItemId: itemA,
      provider,
      status: "failed",
      lastError: "sin stock",
      createdAt: "2026-01-01T10:00:00Z",
    });
    await seedProviderOrder(client, {
      orderItemId: itemA,
      provider,
      status: "completed",
      costTotalUsd: "10.0000",
      createdAt: "2026-01-01T10:05:00Z",
    });

    // Ítem USD con costo congelado del ítem (fallback) y un fallo de producto.
    const itemB = await seedItem(client, {
      orderId: order2.id,
      variantId: variantB.variantId,
      productTitle: "Juego B",
      quantity: 1,
      lineTotal: "10.00",
      costBob: "3.00",
      fulfillmentStatus: "failed",
    });
    await seedProviderOrder(client, {
      orderItemId: itemB,
      provider,
      status: "requires_action",
      lastError: "requiere revisión manual",
      createdAt: "2026-01-02T10:00:00Z",
    });

    // Otro proveedor y pedido cancelado no deben entrar.
    const orderOther = await seedOrder(client, {});
    const itemOther = await seedItem(client, {
      orderId: orderOther.id,
      variantId: variantA.variantId,
      productTitle: "Juego A",
      quantity: 1,
      lineTotal: "50.00",
    });
    await seedProviderOrder(client, { orderItemId: itemOther, provider: otherProvider });
    const orderCancelled = await seedOrder(client, { status: "cancelled" });
    const itemCancelled = await seedItem(client, {
      orderId: orderCancelled.id,
      variantId: variantA.variantId,
      productTitle: "Juego A",
      quantity: 1,
      lineTotal: "50.00",
    });
    await seedProviderOrder(client, { orderItemId: itemCancelled, provider });

    const view = await getProviderDetail(deps, provider, filters("pedidos"));
    assert.equal(view.ok, true);
    if (!view.ok) return;
    const purchases = view.data.purchases;

    assert.equal(purchases.totals.products, 2);
    assert.equal(purchases.totals.quantity, 3);
    assert.equal(purchases.totals.orders, 2);
    assert.equal(purchases.totals.failed, 1);
    // order1: 100.00 BOB + order2: 10 USD * 6.96 = 69.60 BOB.
    assert.equal(purchases.totals.revenueBob, "169.60");
    // costos: 10 USD * 6.96 = 69.60 + 3.00 = 72.60.
    assert.equal(purchases.totals.costBob, "72.60");
    assert.equal(purchases.totals.profitBob, "97.00");

    const rowA = purchases.products.find((row) => row.productTitle === "Juego A");
    assert.ok(rowA);
    assert.equal(rowA.quantity, 2);
    assert.equal(rowA.revenueBob, "100.00");
    assert.equal(rowA.costBob, "69.60");
    assert.equal(rowA.profitBob, "30.40");

    const rowB = purchases.products.find((row) => row.productTitle === "Juego B");
    assert.ok(rowB);
    assert.equal(rowB.revenueBob, "69.60");
    assert.equal(rowB.costBob, "3.00");
    assert.equal(rowB.profitBob, "66.60");
    assert.equal(rowB.failed, 1);

    assert.equal(purchases.orders.length, 2);
    const failureOrder = purchases.orders.find((row) => row.providerStatus === "requires_action");
    assert.ok(failureOrder);
    assert.equal(failureOrder.lastError, "requiere revisión manual");
    assert.ok(failureOrder.orderId);
    assert.match(failureOrder.orderPublicCode, /^PX-/);
  });
});

test("S3: costo ausente se devuelve null (la UI muestra —) en vez de inventar", { skip: !hasDb }, async () => {
  await withTestTransaction(await db(), async (client) => {
    const provider = `pp_${randomUUID().replace(/-/g, "").slice(0, 8)}`;
    await seedProviderAccount(client, provider);
    const variant = await seedVariant(client, "Sin Costo");
    const order = await seedOrder(client, {});
    const item = await seedItem(client, {
      orderId: order.id,
      variantId: variant.variantId,
      productTitle: "Sin Costo",
      quantity: 1,
      lineTotal: "20.00",
      costBob: null,
    });
    await seedProviderOrder(client, { orderItemId: item, provider, costTotalUsd: null });

    const page = await loadProviderPurchases(client, provider);
    assert.equal(page.totals.revenueBob, "20.00");
    assert.equal(page.totals.costBob, null);
    assert.equal(page.totals.profitBob, null);
    assert.equal(page.orders[0]?.costBob, null);
    assert.equal(page.orders[0]?.profitBob, null);
  });
});

test("S1: fallos de producto y sync se acotan al proveedor pedido", { skip: !hasDb }, async () => {
  await withTestTransaction(await db(), async (client) => {
    const providerA = `fa_${randomUUID().replace(/-/g, "").slice(0, 8)}`;
    const providerB = `fb_${randomUUID().replace(/-/g, "").slice(0, 8)}`;
    const session = await seedAdmin(client);
    const deps = await adminDeps(client, session);
    await seedProviderAccount(client, providerA);
    await seedProviderAccount(client, providerB);
    const variant = await seedVariant(client, "Fallable");
    const order = await seedOrder(client, {});

    const itemA = await seedItem(client, {
      orderId: order.id,
      variantId: variant.variantId,
      productTitle: "Fallable",
      quantity: 1,
      lineTotal: "10.00",
      fulfillmentStatus: "failed",
    });
    await seedProviderOrder(client, {
      orderItemId: itemA,
      provider: providerA,
      status: "failed",
      lastError: "fallo de A",
    });
    const itemB = await seedItem(client, {
      orderId: order.id,
      variantId: variant.variantId,
      productTitle: "Fallable",
      quantity: 1,
      lineTotal: "10.00",
      fulfillmentStatus: "failed",
    });
    await seedProviderOrder(client, {
      orderItemId: itemB,
      provider: providerB,
      status: "failed",
      lastError: "fallo de B",
    });
    await client.query(
      `INSERT INTO provider_sync_runs (provider, status, items_seen, items_changed, error, trigger)
       VALUES ($1, 'failed', 1, 0, 'sync A caído', 'cron'),
              ($2, 'failed', 2, 1, 'sync B caído', 'manual'),
              ($1, 'ok', 3, 1, NULL, 'cron')`,
      [providerA, providerB],
    );

    const view = await getProviderDetail(deps, providerA, filters("fallos"));
    assert.equal(view.ok, true);
    if (!view.ok) return;
    assert.equal(view.data.failures.length, 1);
    assert.equal(view.data.failures[0]?.provider, providerA);
    assert.equal(view.data.failures[0]?.lastError, "fallo de A");
    assert.ok(view.data.failures[0]?.orderId);
    assert.equal(view.data.syncFailures.length, 1);
    assert.equal(view.data.syncFailures[0]?.provider, providerA);
    assert.equal(view.data.syncFailures[0]?.error, "sync A caído");

    const directFailures = await listProviderFailures(client, { provider: providerB, limit: 10 });
    assert.equal(directFailures.length, 1);
    assert.equal(directFailures[0]?.provider, providerB);
    const directSync = await listFailedSyncRuns(client, providerB, 10);
    assert.equal(directSync.length, 1);
    assert.equal(directSync[0]?.error, "sync B caído");
  });
});
