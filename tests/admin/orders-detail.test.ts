/**
 * U5 — detalle del pedido (AC-ORD-2/6, AC-SEC-6): sin contenido entregado, con
 * referencias a conversación y reembolsos. PG real; cada test en una TX con ROLLBACK.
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
import { getOrder } from "../../src/features/admin/application/get-order.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { ERROR_HTTP_STATUS } from "../../src/lib/errors/codes.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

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
    getIp: async () => null,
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

async function seedOrderWithDetail(c: PoolClient): Promise<{
  orderId: string;
  itemId: string;
  paymentId: string;
  refundId: string;
  conversationId: string;
}> {
  const email = `g-${randomUUID().slice(0, 8)}@test.local`;
  const order = await c.query<{ id: string }>(
    `INSERT INTO orders (guest_email, buyer_type, access_token_hash, status, needs_attention, currency,
                         subtotal, discount_total, total, price_audience, fx_rate_to_bob)
     VALUES ($1, 'guest', $2, 'paid', true, 'BOB', 30, 0, 30, 'client', '6.960000') RETURNING id`,
    [email, createHash("sha256").update(randomUUID()).digest()],
  );
  const orderId = order.rows[0].id;
  const variant = await c.query<{ id: string }>(`SELECT id FROM product_variants LIMIT 1`);
  const item = await c.query<{ id: string }>(
    `INSERT INTO order_items (order_id, variant_id, product_title, variant_name, fulfillment_type,
                              quantity, list_price, unit_price, line_total, fulfillment_status, failure_reason)
     VALUES ($1, $2, 'Producto X', 'Variante A', 'manual_chat', 2, 15, 15, 30, 'failed', 'sin stock')
     RETURNING id`,
    [orderId, variant.rows[0]?.id ?? randomUUID()],
  );
  const payment = await c.query<{ id: string }>(
    `INSERT INTO payments (order_id, method_code, status, currency, amount_expected, amount_bob, confirmed_at, amount_received)
     VALUES ($1, 'qr_bob', 'confirmed', 'BOB', 30, 30, now(), 30) RETURNING id`,
    [orderId],
  );
  const refund = await c.query<{ id: string }>(
    `INSERT INTO refunds (order_id, payment_id, order_item_id, amount_bob, destination, status)
     VALUES ($1, $2, $3, 30, 'original_method', 'requested') RETURNING id`,
    [orderId, payment.rows[0].id, item.rows[0].id],
  );
  const conversation = await c.query<{ id: string }>(
    `INSERT INTO conversations (topic, order_id, guest_email, status) VALUES ('order_issue', $1, $2, 'open') RETURNING id`,
    [orderId, email],
  );
  return {
    orderId,
    itemId: item.rows[0].id,
    paymentId: payment.rows[0].id,
    refundId: refund.rows[0].id,
    conversationId: conversation.rows[0].id,
  };
}

test("detalle con ítems, pagos y referencias, sin contenido entregado", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const seeded = await seedOrderWithDetail(c);
    const result = await getOrder(depsFor(c, admin), { orderId: seeded.orderId });
    assert.equal(result.ok, true);
    if (!result.ok) return;

    const { order, items, payments, refundIds, conversationId } = result.data;
    assert.equal(order.status, "paid");
    assert.equal(order.total, "30.00");
    assert.equal(items.length, 1);
    assert.equal(items[0]?.failureReason, "sin stock");
    assert.equal(items[0]?.fulfillmentType, "manual_chat");
    assert.equal(items[0]?.provider, null);
    assert.equal(payments[0]?.methodCode, "qr_bob");
    assert.equal(payments[0]?.amountExpected, "30.00");
    assert.deepEqual(refundIds, [seeded.refundId]);
    assert.equal(conversationId, seeded.conversationId);
    // AC-ORD-2: ningún campo de contenido ni de token de acceso en el DTO.
    assert.doesNotMatch(JSON.stringify(result.data), /content_enc|payload_enc|access_token_hash/);
    assert.deepEqual(Object.keys(order).sort(), [
      "buyerType", "clientEmail", "completedAt", "createdAt", "createdByAdmin", "currency",
      "discountTotal", "expiresAt", "id", "needsAttention", "origin", "paidAt", "publicCode",
      "status", "subtotal", "total",
    ]);
    // Origen por defecto del checkout y sin creador admin en un pedido de tienda.
    assert.equal(order.origin, "storefront");
    assert.equal(order.createdByAdmin, null);
  });
});

test("pedido inexistente o id inválido devuelve 404", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    for (const orderId of [randomUUID(), "no-es-uuid"]) {
      const result = await getOrder(depsFor(c, admin), { orderId });
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(ERROR_HTTP_STATUS[result.error.code as "ORDER_NOT_FOUND"], 404);
    }
  });
});

test("detalle exige admin: sin sesión 401 y cliente 403", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const seeded = await seedOrderWithDetail(c);
    const anonymous = await getOrder(depsFor(c, null), { orderId: seeded.orderId });
    assert.equal(anonymous.ok, false);
    if (!anonymous.ok) assert.equal(anonymous.error.code, "UNAUTHENTICATED");

    const customer = await getOrder(depsFor(c, { userId: randomUUID(), role: "customer" }), {
      orderId: seeded.orderId,
    });
    assert.equal(customer.ok, false);
    if (!customer.ok) assert.equal(customer.error.code, "FORBIDDEN");
  });
});
