/**
 * Flujo completo del correo de reembolso (AC-RE-1…4, owner Checkout):
 * productor real de Pagos (`requestRefund` / `approveRefundRequest`) → outbox
 * `jobs` en la misma TX → consumidor (`runRefundEmailTick`) → puerto de correo.
 *
 * Prueba que el payload que escribe Pagos es exactamente el que el consumidor
 * espera: una notificación por transición, sin duplicados al reintentar el tick.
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
import { isolateEmailQueue } from "./email-queue-isolation.ts";
import { requestRefund } from "../../src/features/payments/lib/request-refund.ts";
import { approveRefundRequest } from "../../src/features/payments/lib/approve-refund.ts";
import { runRefundEmailTick } from "../../src/features/checkout/lib/email/refund-state-email.ts";
import type {
  TransactionalEmailMessage,
  TransactionalEmailPort,
} from "../../src/features/checkout/lib/email/transactional-email.ts";
import type { OrderReleasePort } from "../../src/features/payments/ports/order-release-port.ts";

const released: OrderReleasePort = { isReleasedForRefund: async () => true };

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

type Sent = TransactionalEmailMessage & { to: string };

function fakePort(): { port: TransactionalEmailPort; sent: Sent[] } {
  const sent: Sent[] = [];
  return {
    sent,
    port: {
      async send(message) {
        sent.push(message as Sent);
        return { ok: true, providerMessageId: null };
      },
    },
  };
}

async function seedCustomerOrder(c: PoolClient): Promise<{
  userId: string;
  orderId: string;
  itemId: string;
  conversationId: string;
  email: string;
}> {
  const email = `flow-${randomUUID().slice(0, 8)}@test.local`;
  const user = await c.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, full_name, role)
     VALUES ($1, 'fixture-hash', 'Fixture Flow', 'customer') RETURNING id`,
    [email],
  );
  const userId = user.rows[0].id;

  const productId = randomUUID();
  await c.query(`INSERT INTO products (id, title, slug, status) VALUES ($1, 'P', $2, 'active')`, [
    productId,
    `flow-${productId}`,
  ]);
  const variantId = randomUUID();
  await c.query(
    `INSERT INTO product_variants (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
     VALUES ($1, $2, 'v', 'own_stock', 'fixed', 100, true)`,
    [variantId, productId],
  );

  const order = await c.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, buyer_type, access_token_hash, status, currency,
       subtotal, discount_total, total, expires_at, price_audience, fx_rate_to_bob
     ) VALUES ($1, 'customer', $2, 'paid', 'BOB', 100, 0, 100,
               now() + interval '20 minutes', 'client', 6.96)
     RETURNING id`,
    [userId, createHash("sha256").update(randomUUID()).digest()],
  );
  const orderId = order.rows[0].id;

  const item = await c.query<{ id: string }>(
    `INSERT INTO order_items (
       order_id, variant_id, product_title, variant_name, fulfillment_type,
       quantity, list_price, unit_price, line_total, fulfillment_status
     ) VALUES ($1, $2, 'P', 'v', 'own_stock', 1, 100, 100, 100, 'delivered')
     RETURNING id`,
    [orderId, variantId],
  );

  await c.query(
    `UPDATE payment_methods SET is_enabled = true WHERE code = 'qr_bob'`,
  );
  await c.query(
    `INSERT INTO payments (
       order_id, method_code, status, currency, amount_expected, amount_received,
       amount_bob, confirmed_at
     ) VALUES ($1, 'qr_bob', 'confirmed', 'BOB', 100, 100, 100, now())`,
    [orderId],
  );

  const conversation = await c.query<{ id: string }>(
    `INSERT INTO conversations (user_id, order_id, topic, status)
     VALUES ($1, $2, 'order_issue', 'open') RETURNING id`,
    [userId, orderId],
  );

  return {
    userId,
    orderId,
    itemId: item.rows[0].id,
    conversationId: conversation.rows[0].id,
    email,
  };
}

test("flujo: solicitud → correo, aprobación → correo, sin duplicados", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    await isolateEmailQueue(c);
    const fx = await seedCustomerOrder(c);

    const requested = await requestRefund(
      c,
      {
        conversationId: fx.conversationId,
        orderId: fx.orderId,
        orderItemId: fx.itemId,
        reason: null,
        requestedByUserId: fx.userId,
      },
      released,
    );
    assert.equal(requested.kind, "requested");

    const { port, sent } = fakePort();
    const firstTick = await runRefundEmailTick({ db: c, emailPort: port, workerId: "test" });
    assert.equal(firstTick.sent, 1);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, fx.email);
    assert.equal(
      (sent[0] as { variables: { status: string } }).variables.status,
      "solicitado",
    );

    // Segundo tick sin cambios: nada se reenvía.
    const idle = await runRefundEmailTick({ db: c, emailPort: port, workerId: "test" });
    assert.equal(idle.claimed, 0);
    assert.equal(sent.length, 1);

    const refundId = await c
      .query<{ id: string }>(
        `SELECT id FROM refunds WHERE order_item_id = $1 AND status = 'requested'`,
        [fx.itemId],
      )
      .then((res) => res.rows[0].id);

    const approved = await approveRefundRequest(c, {
      refundId,
      actorUserId: fx.userId,
      destination: "wallet",
      ip: null,
    });
    assert.equal(approved.status, "done");

    const secondTick = await runRefundEmailTick({ db: c, emailPort: port, workerId: "test" });
    assert.equal(secondTick.sent, 1);
    assert.equal(sent.length, 2);
    assert.equal(
      (sent[1] as { variables: { status: string } }).variables.status,
      "completado",
    );
    // Un correo por transición, cada uno con su propio job.
    const jobs = await c.query<{ status: string }>(
      `SELECT status FROM jobs WHERE queue = 'email' AND type = 'pagos.refund_state'`,
    );
    assert.equal(jobs.rows.length, 2);
    assert.ok(jobs.rows.every((row) => row.status === "done"));
  });
});
