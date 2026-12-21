/**
 * F6 — filtro de entrega y cola operativa embebida en el listado unificado.
 * Nivel 3: PG real, cada test en una TX con ROLLBACK.
 */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { listOrders } from "../../src/features/admin/application/list-orders.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { ERROR_HTTP_STATUS } from "../../src/lib/errors/codes.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

function at(offsetMinutes: number): string {
  return new Date(Date.now() + offsetMinutes * 60_000).toISOString();
}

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

type TestDeps = AdminDeps & { enterRequestScope: () => Promise<void> };

function depsFor(client: PoolClient, session: SessionDTO | null): TestDeps {
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.7",
    pool: { query: (text: string, params?: unknown[]) => client.query(text, params) } as AdminDeps["pool"],
    invalidate: () => {},
    securitySink: () => {},
    enterRequestScope: async () => {},
  };
}

async function seedAdmin(c: PoolClient): Promise<SessionDTO> {
  const userId = randomUUID();
  await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`, [
    userId,
    `admin-${userId}@test.local`,
  ]);
  return { userId, role: "admin" };
}

async function seedProviderVariant(c: PoolClient, provider: string): Promise<string> {
  const result = await c.query<{ id: string }>(
    `INSERT INTO provider_variants (provider, external_price_id, cost) VALUES ($1, $2, '1.0000') RETURNING id`,
    [provider, `ext-${randomUUID()}`],
  );
  return result.rows[0].id;
}

async function seedVariant(c: PoolClient, providerVariantId: string): Promise<string> {
  const slug = `f6-${randomUUID().slice(0, 8)}`;
  const product = await c.query<{ id: string }>(
    `INSERT INTO products (title, slug, status, description) VALUES ($1, $2, 'active', 't') RETURNING id`,
    [`P-${slug}`, slug],
  );
  const variant = await c.query<{ id: string }>(
    `INSERT INTO product_variants (
       product_id, name, fulfillment_type, provider_variant_id, price_mode, list_price,
       is_enabled, price_client_bob_mode, price_client_bob_amount
     ) VALUES ($1, 'v-f6', 'provider_code', $2, 'fixed', '0', true, 'manual', '10.00')
     RETURNING id`,
    [product.rows[0].id, providerVariantId],
  );
  return variant.rows[0].id;
}

type SeedOrderInput = {
  status?: string;
  email?: string;
  createdAt?: string;
};

async function seedOrder(c: PoolClient, input: SeedOrderInput = {}): Promise<string> {
  const email = input.email ?? `f6-${randomUUID().slice(0, 8)}@test.local`;
  const result = await c.query<{ id: string }>(
    `INSERT INTO orders (
       guest_email, buyer_type, access_token_hash, status, needs_attention,
       currency, subtotal, discount_total, total, price_audience, fx_rate_to_bob,
       created_at, origin
     ) VALUES ($1, 'guest', $2, $3, false, 'BOB', 15, 0, 15, 'client', '6.960000', $4::timestamptz, 'storefront')
     RETURNING id`,
    [
      email,
      createHash("sha256").update(randomUUID()).digest(),
      input.status ?? "paid",
      input.createdAt ?? new Date().toISOString(),
    ],
  );
  return result.rows[0].id;
}

async function seedItem(
  c: PoolClient,
  input: {
    orderId: string;
    variantId: string;
    type: string;
    status: string;
    title?: string;
    failureReason?: string | null;
  },
): Promise<string> {
  const result = await c.query<{ id: string }>(
    `INSERT INTO order_items (order_id, variant_id, product_title, variant_name, fulfillment_type,
                              quantity, list_price, unit_price, line_total, fulfillment_status, failure_reason)
     VALUES ($1, $2, $3, 'V', $4, 1, 10, 10, 10, $5, $6)
     RETURNING id`,
    [
      input.orderId,
      input.variantId,
      input.title ?? "Producto F6",
      input.type,
      input.status,
      input.failureReason ?? null,
    ],
  );
  return result.rows[0].id;
}

test("S2: filtro delivery manual_pending y failed sobre pedidos vivos, combinable, con total y keyset", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const provider = `f6-prov-${randomUUID().slice(0, 8)}`;
    const providerVariantId = await seedProviderVariant(c, provider);
    const variantId = await seedVariant(c, providerVariantId);

    const manualPending = await seedOrder(c, { email: `manual-${randomUUID().slice(0, 6)}@test.local`, createdAt: at(1) });
    await seedItem(c, { orderId: manualPending, variantId, type: "manual_chat", status: "awaiting_manual" });
    await c.query(`UPDATE orders SET needs_attention = true WHERE id = $1`, [manualPending]);

    const failedOwn = await seedOrder(c, { email: `failed-${randomUUID().slice(0, 6)}@test.local`, status: "fulfilling", createdAt: at(2) });
    await seedItem(c, { orderId: failedOwn, variantId, type: "own_stock", status: "failed", failureReason: "OWN_STOCK_UNIT_COUNT_MISMATCH" });

    const failedProvider = await seedOrder(c, { email: `failed-p-${randomUUID().slice(0, 6)}@test.local`, createdAt: at(3) });
    await seedItem(c, { orderId: failedProvider, variantId, type: "provider_code", status: "failed", failureReason: "PROVIDER_VARIANT_MISSING" });

    const both = await seedOrder(c, { email: `both-${randomUUID().slice(0, 6)}@test.local`, createdAt: at(4) });
    await seedItem(c, { orderId: both, variantId, type: "manual_chat", status: "awaiting_manual" });
    await seedItem(c, { orderId: both, variantId, type: "own_stock", status: "failed", failureReason: "OWN_STOCK_PAYLOAD_INVALID" });
    await c.query(`UPDATE orders SET needs_attention = true WHERE id = $1`, [both]);

    // awaiting_manual de tipo no manual no entra en manual_pending; failed lo captura.
    const awaitingNonManual = await seedOrder(c, { email: `nonmanual-${randomUUID().slice(0, 6)}@test.local`, createdAt: at(5) });
    await seedItem(c, { orderId: awaitingNonManual, variantId, type: "provider_code", status: "awaiting_manual" });

    const cancelled = await seedOrder(c, { status: "cancelled", createdAt: at(6) });
    await seedItem(c, { orderId: cancelled, variantId, type: "manual_chat", status: "awaiting_manual" });

    const expired = await seedOrder(c, { status: "expired", createdAt: at(7) });
    await seedItem(c, { orderId: expired, variantId, type: "own_stock", status: "failed", failureReason: "OWN_STOCK_UNIT_COUNT_MISMATCH" });

    const aliveOther = await seedOrder(c, { email: `alive-${randomUUID().slice(0, 6)}@test.local`, createdAt: at(8) });
    await seedItem(c, { orderId: aliveOther, variantId, type: "provider_code", status: "pending" });

    const base = { provider, limit: 50 };

    const pending = await listOrders(depsFor(c, admin), { ...base, delivery: "manual_pending" });
    assert.equal(pending.ok, true);
    if (!pending.ok) return;
    const pendingIds = pending.data.items.map((i) => i.id);
    assert.deepEqual(new Set(pendingIds), new Set([manualPending, both]));
    assert.equal(pending.data.total, 2);
    assert.equal(new Set(pendingIds).size, pendingIds.length);

    const failed = await listOrders(depsFor(c, admin), { ...base, delivery: "failed" });
    assert.equal(failed.ok, true);
    if (!failed.ok) return;
    assert.deepEqual(new Set(failed.data.items.map((i) => i.id)), new Set([failedOwn, failedProvider, both]));
    assert.equal(failed.data.total, 3);

    const combined = await listOrders(depsFor(c, admin), {
      ...base,
      delivery: "manual_pending",
      status: "paid",
      needsAttention: true,
    });
    assert.equal(combined.ok, true);
    if (!combined.ok) return;
    assert.deepEqual(new Set(combined.data.items.map((i) => i.id)), new Set([manualPending, both]));
    assert.equal(combined.data.total, 2);

    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 5; page += 1) {
      const result = await listOrders(depsFor(c, admin), {
        provider,
        delivery: "manual_pending",
        limit: 1,
        cursor,
      });
      assert.equal(result.ok, true);
      if (!result.ok) return;
      seen.push(...result.data.items.map((i) => i.id));
      assert.equal(result.data.total, 2);
      cursor = result.data.nextCursor ?? undefined;
      if (!cursor) break;
    }
    assert.deepEqual(new Set(seen), new Set([manualPending, both]));
    assert.equal(seen.length, 2);
  });
});

test("S2: delivery fuera de allowlist devuelve VALIDATION_FAILED 422", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const result = await listOrders(depsFor(c, admin), { delivery: "otro" as never });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.error.code, "VALIDATION_FAILED");
    assert.equal(ERROR_HTTP_STATUS.VALIDATION_FAILED, 422);
  });
});

test("S3: deliveryItems expone solo ítems operativos allowlisted y flags por pedido vivo", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const provider = `f6-items-${randomUUID().slice(0, 8)}`;
    const providerVariantId = await seedProviderVariant(c, provider);
    const variantId = await seedVariant(c, providerVariantId);
    const email = `f6-items-${randomUUID().slice(0, 8)}@test.local`;

    const orderId = await seedOrder(c, { email });
    const manualId = await seedItem(c, {
      orderId,
      variantId,
      type: "manual_chat",
      status: "awaiting_manual",
      title: "Manual F6",
    });
    const retryableId = await seedItem(c, {
      orderId,
      variantId,
      type: "own_stock",
      status: "failed",
      title: "Propio F6",
      failureReason: "OWN_STOCK_UNIT_COUNT_MISMATCH",
    });
    const permanentId = await seedItem(c, {
      orderId,
      variantId,
      type: "provider_code",
      status: "failed",
      title: "Proveedor F6",
      failureReason: "PROVIDER_VARIANT_MISSING",
    });
    await seedItem(c, { orderId, variantId, type: "provider_code", status: "pending", title: "No operativo" });

    const result = await listOrders(depsFor(c, admin), { email });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    const row = result.data.items.find((item) => item.id === orderId);
    assert.ok(row);
    assert.equal(row.deliveryItems.length, 3);

    const byId = new Map(row.deliveryItems.map((item) => [item.id, item]));
    assert.deepEqual(byId.get(manualId), {
      id: manualId,
      productTitle: "Manual F6",
      fulfillmentStatus: "awaiting_manual",
      deliveryType: "manual",
      manualFulfillmentType: null,
      buyerInputFields: [],
      quantity: 1,
      canRetry: false,
      canRelease: false,
      isProviderFailure: false,
      canWalletRefund: false,
      isGuestOrder: true,
      refundStatus: null,
    });
    assert.deepEqual(byId.get(retryableId), {
      id: retryableId,
      productTitle: "Propio F6",
      fulfillmentStatus: "failed",
      deliveryType: "automatico",
      manualFulfillmentType: null,
      buyerInputFields: [],
      quantity: 1,
      canRetry: true,
      canRelease: true,
      isProviderFailure: false,
      canWalletRefund: false,
      isGuestOrder: true,
      refundStatus: null,
    });
    assert.deepEqual(byId.get(permanentId), {
      id: permanentId,
      productTitle: "Proveedor F6",
      fulfillmentStatus: "failed",
      deliveryType: "automatico",
      manualFulfillmentType: null,
      buyerInputFields: [],
      quantity: 1,
      canRetry: false,
      canRelease: false,
      isProviderFailure: true,
      canWalletRefund: false,
      isGuestOrder: true,
      refundStatus: null,
    });
    const serialized = JSON.stringify(row.deliveryItems);
    assert.equal(serialized.includes("failure_reason"), false);
    assert.equal(serialized.includes("failureReason"), false);
    assert.equal(serialized.includes("OWN_STOCK_UNIT_COUNT_MISMATCH"), false);
    assert.equal(serialized.includes("PROVIDER_VARIANT_MISSING"), false);
  });
});

test("S3: pedidos cancelados o expirados no exponen deliveryItems", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const provider = `f6-dead-${randomUUID().slice(0, 8)}`;
    const providerVariantId = await seedProviderVariant(c, provider);
    const variantId = await seedVariant(c, providerVariantId);

    for (const status of ["cancelled", "expired"]) {
      const email = `f6-${status}-${randomUUID().slice(0, 6)}@test.local`;
      const orderId = await seedOrder(c, { email, status });
      await seedItem(c, { orderId, variantId, type: "manual_chat", status: "awaiting_manual" });
      await seedItem(c, { orderId, variantId, type: "own_stock", status: "failed", failureReason: "OWN_STOCK_UNIT_COUNT_MISMATCH" });
      const result = await listOrders(depsFor(c, admin), { email });
      assert.equal(result.ok, true);
      if (!result.ok) return;
      const row = result.data.items.find((item) => item.id === orderId);
      assert.ok(row);
      assert.deepEqual(row.deliveryItems, []);
    }
  });
});
