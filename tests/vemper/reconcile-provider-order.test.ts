/**
 * Z4 — sondeo sin webhooks contra `playnex_test` (gated sin DATABASE_URL_TEST).
 * AC-V24/V42: el estado se resuelve leyendo; la entrega persiste cifrada y
 * `unknown` nunca se abandona, se reintenta con backoff.
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";

const KEYRING = Buffer.concat([Buffer.from([1]), Buffer.from([1]), randomBytes(32)]).toString("base64");
process.env.PLAYNEX_DATA_KEYRING = KEYRING;

const { reconcileProviderOrder } = await import(
  "../../src/features/vemper/application/reconcile-provider-order.ts"
);
const { retryPendingOrders } = await import(
  "../../src/features/vemper/application/retry-pending-orders.ts"
);
import type { ZonaMovieClient } from "../../src/features/vemper/ports/zonamovie-client.ts";
import { zonaMovieWork, type WorkClient } from "../../src/features/vemper/ports/work-client";
import type { ProviderCall } from "../../src/features/vemper/domain/error-classification.ts";
import { getIntentById } from "../../src/features/vemper/data/provider-orders.ts";

const hasDb = isHappyPathAvailable();
let sharedPool: Pool | null = null;

async function pool(): Promise<Pool> {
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

const PROVIDER = "zonamovie";
const ok = (body: unknown): ProviderCall<unknown> => ({ ok: true, status: 200, body });
const failure = (
  kind: "business" | "rate_limited" | "transient" | "timeout" | "config",
  status: number | null = 500,
): ProviderCall<unknown> => ({ ok: false, kind, status, detail: null, retryAfterMs: null });

type Fixture = { providerOrderId: string; orderItemId: string };

async function seedOrderWithLine(
  c: PoolClient,
  opts: {
    externalId?: string | null;
    status?: "processing" | "unknown" | "pending";
    nextRetryMinutesAgo?: number;
  } = {},
): Promise<Fixture> {
  const productId = randomUUID();
  await c.query(`INSERT INTO products (id, title, slug, status) VALUES ($1, 'P', $2, 'active')`, [
    productId,
    `p-${productId}`,
  ]);
  const providerVariantId = randomUUID();
  await c.query(
    `INSERT INTO provider_variants (id, provider, external_price_id, cost, is_active)
     VALUES ($1, $2, $3, 0.1, true)`,
    [providerVariantId, PROVIDER, `plan-${providerVariantId}`],
  );
  const variantId = randomUUID();
  await c.query(
    `INSERT INTO product_variants
       (id, product_id, name, fulfillment_type, provider_variant_id, price_mode, list_price, is_enabled)
     VALUES ($1, $2, 'v', 'provider_code', $3, 'fixed', 10, true)`,
    [variantId, productId, providerVariantId],
  );
  const orderId = randomUUID();
  await c.query(
    `INSERT INTO orders
       (id, buyer_type, guest_email, status, price_audience, fx_rate_to_bob, subtotal, total, paid_at)
     VALUES ($1, 'guest', $2, 'paid', 'client', 1, 10, 10, now())`,
    [orderId, `g-${orderId}@test.local`],
  );
  const orderItemId = randomUUID();
  await c.query(
    `INSERT INTO order_items
       (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
        quantity, list_price, unit_price, line_total, fulfillment_status)
     VALUES ($1, $2, $3, 'Producto', 'Variante', 'provider_code', 1, 10, 10, 10, 'pending')`,
    [orderItemId, orderId, variantId],
  );
  const providerOrderId = randomUUID();
  await c.query(
    `INSERT INTO provider_orders
       (id, order_item_id, provider, status, idempotency_key, external_order_id,
        retry_count, next_retry_at)
     VALUES ($1, $2, $3, $4, $5, $6, 1, now() - ($7::int * interval '1 minute'))`,
    [
      providerOrderId,
      orderItemId,
      PROVIDER,
      opts.status ?? "processing",
      `${orderItemId}-1`,
      opts.externalId === undefined ? "line-1" : opts.externalId,
      opts.nextRetryMinutesAgo ?? 1,
    ],
  );
  return { providerOrderId, orderItemId };
}

function fakeClient(input: {
  status?: ProviderCall<unknown>;
  full?: ProviderCall<unknown>;
}): WorkClient {
  return zonaMovieWork({
    lines: async () => ok({ items: [], total: 0 }),
    line: async (_id, options) =>
      options?.credentials === false
        ? (input.status ?? ok({ id: "line-1", is_active: true }))
        : (input.full ?? ok({ id: "line-1", is_active: true, username: "u", password: "p", host: "h" })),
    createLine: async () => failure("business", 400),
  });
}

async function reconcile(
  c: PoolClient,
  fixture: Fixture,
  client: WorkClient,
) {
  const intent = await getIntentById(c, fixture.providerOrderId);
  assert.ok(intent);
  return reconcileProviderOrder(
    { db: c, client, provider: PROVIDER, correlationId: "test-reconcile", now: () => Date.now() },
    { intent },
  );
}

test("línea activa: entrega cifrada y cierra la orden", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const fixture = await seedOrderWithLine(c);
    const result = await reconcile(c, fixture, fakeClient({}));
    assert.equal(result.outcome, "delivered");

    const delivery = await c.query<{ source: string }>(
      `SELECT source FROM deliveries WHERE order_item_id = $1`,
      [fixture.orderItemId],
    );
    assert.equal(delivery.rowCount, 1);
    assert.equal(delivery.rows[0].source, "provider");

    const item = await c.query<{ fulfillment_status: string }>(
      `SELECT fulfillment_status FROM order_items WHERE id = $1`,
      [fixture.orderItemId],
    );
    assert.equal(item.rows[0].fulfillment_status, "delivered");

    const intent = await getIntentById(c, fixture.providerOrderId);
    assert.equal(intent?.status, "completed");
  });
});

test("línea inactiva: unknown con backoff, sin entrega", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const fixture = await seedOrderWithLine(c);
    const result = await reconcile(
      c,
      fixture,
      fakeClient({ status: ok({ id: "line-1", is_active: false }) }),
    );
    assert.equal(result.outcome, "unknown");
    const intent = await getIntentById(c, fixture.providerOrderId);
    assert.equal(intent?.status, "unknown");
    assert.ok(intent?.nextRetryAt !== null);
    const delivery = await c.query(`SELECT 1 FROM deliveries WHERE order_item_id = $1`, [
      fixture.orderItemId,
    ]);
    assert.equal(delivery.rowCount, 0);
  });
});

test("sin permiso de credenciales (403): failed", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const fixture = await seedOrderWithLine(c);
    const result = await reconcile(
      c,
      fixture,
      fakeClient({ status: ok({ id: "line-1", is_active: true }), full: failure("config", 403) }),
    );
    assert.equal(result.outcome, "failed");
    const intent = await getIntentById(c, fixture.providerOrderId);
    assert.equal(intent?.status, "failed");
  });
});

test("lectura transitoria: unknown, el intent no se pierde", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const fixture = await seedOrderWithLine(c);
    const result = await reconcile(c, fixture, fakeClient({ status: failure("transient", 503) }));
    assert.equal(result.outcome, "unknown");
    const intent = await getIntentById(c, fixture.providerOrderId);
    assert.equal(intent?.status, "unknown");
  });
});

test("el tick resuelve un unknown vencido sin webhook", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const fixture = await seedOrderWithLine(c, { status: "unknown", nextRetryMinutesAgo: 5 });
    const result = await retryPendingOrders({
      db: c,
      client: fakeClient({}),
      provider: PROVIDER,
      correlationId: "test-retry",
      now: () => Date.now(),
      limit: 10,
    });
    assert.ok(result.claimed >= 1);
    assert.equal(result.reconciled, 1);
    const item = await c.query<{ fulfillment_status: string }>(
      `SELECT fulfillment_status FROM order_items WHERE id = $1`,
      [fixture.orderItemId],
    );
    assert.equal(item.rows[0].fulfillment_status, "delivered");
  });
});

test("intent sin línea externa delega en create (y solo pausa sin cuenta)", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const fixture = await seedOrderWithLine(c, { status: "pending", externalId: null });
    // Plan externo inexistente → create falla tipado y no llama al proveedor.
    const result = await retryPendingOrders({
      db: c,
      client: fakeClient({}),
      provider: PROVIDER,
      correlationId: "test-retry-2",
      now: () => Date.now(),
      limit: 10,
    });
    assert.equal(result.claimed, 1);
    assert.equal(result.deferred, 1);
    const row = await c.query<{ status: string; next_retry_at: string | null }>(
      `SELECT status, next_retry_at FROM provider_orders WHERE id = $1`,
      [fixture.providerOrderId],
    );
    assert.equal(row.rows[0].status, "pending");
    assert.ok(row.rows[0].next_retry_at !== null);
  });
});
