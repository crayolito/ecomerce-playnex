/**
 * U5 — refunds: wallet BOB con fx congelado; guest original_method sin ledger.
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
import {
  adminMarkRefundDone,
  createRefund,
} from "../../src/features/payments/lib/refunds.ts";

let sharedPool: Pool | null = null;
async function testPool(): Promise<Pool> {
  if (!isHappyPathAvailable()) throw new Error("playnex_test no disponible");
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

async function seedUser(c: PoolClient): Promise<string> {
  const row = await c.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role) VALUES ($1,'x','customer') RETURNING id`,
    [`r-${randomUUID().slice(0, 8)}@example.com`],
  );
  return row.rows[0].id;
}

async function seedVariant(c: PoolClient): Promise<string> {
  const productId = randomUUID();
  await c.query(
    `INSERT INTO products (id, title, slug, status) VALUES ($1, $2, $3, 'active')`,
    [productId, `P ${productId}`, `p-${productId}`],
  );
  const variantId = randomUUID();
  await c.query(
    `INSERT INTO product_variants
       (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
     VALUES ($1, $2, 'v', 'own_stock', 'fixed', 10, true)`,
    [variantId, productId],
  );
  return variantId;
}

async function seedPaidOrder(
  c: PoolClient,
  opts: {
    currency: "BOB" | "USD";
    total: string;
    fx: string;
    userId: string | null;
    method: string;
  },
): Promise<{ orderId: string; paymentId: string }> {
  await c.query(
    `UPDATE payment_methods SET is_enabled = true WHERE code = $1`,
    [opts.method],
  );
  const hash = createHash("sha256").update(randomUUID()).digest();
  const order = await c.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, expires_at,
       price_audience, fx_rate_to_bob
     ) VALUES (
       $1, $2, $3, $4, 'paid',
       $5, $6::numeric, 0, $6::numeric, now() + interval '20 minutes',
       'client', $7::numeric
     ) RETURNING id`,
    [
      opts.userId,
      opts.userId ? null : `g-${randomUUID().slice(0, 8)}@ex.com`,
      opts.userId ? "customer" : "guest",
      hash,
      opts.currency,
      opts.total,
      opts.fx,
    ],
  );
  const orderId = order.rows[0].id;
  // AC-R-22: reembolso por ítem (una fila por línea); línea única = total.
  const variantId = await seedVariant(c);
  await c.query(
    `INSERT INTO order_items (
       order_id, variant_id, product_title, variant_name, fulfillment_type,
       quantity, list_price, unit_price, line_total
     ) VALUES ($1, $2, 'P', 'v', 'own_stock', 1, $3::numeric, $3::numeric, $3::numeric)`,
    [orderId, variantId, opts.total],
  );
  const amountBob =
    opts.currency === "BOB" ? opts.total : "69.60"; // 10*6.96 for fixed tests
  const pay = await c.query<{ id: string }>(
    `INSERT INTO payments (
       order_id, method_code, status, currency, amount_expected, amount_received,
       amount_bob, confirmed_at
     ) VALUES (
       $1, $2, 'confirmed', $3, $4::numeric, $4::numeric, $5::numeric, now()
     ) RETURNING id`,
    [orderId, opts.method, opts.currency, opts.total, amountBob],
  );
  return { orderId, paymentId: pay.rows[0].id };
}

const gated = !isHappyPathAvailable();

test(
  "AC-R-WALLET: USD user refund → wallet BOB con fx congelado fijo",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const userId = await seedUser(c);
      const { orderId, paymentId } = await seedPaidOrder(c, {
        currency: "USD",
        total: "10.00",
        fx: "6.960000",
        userId,
        method: "binance_pay",
      });
      const refund = await createRefund(c, {
        orderId,
        paymentId,
        requestedBy: userId,
      });
      assert.equal(refund.destination, "wallet");
      assert.equal(refund.amountBob, "69.60");
      assert.equal(refund.status, "done");
      const ledger = await c.query(
        `SELECT amount::text AS amount FROM wallet_ledger WHERE refund_id = $1`,
        [refund.refundId],
      );
      assert.equal(ledger.rows.length, 1);
      assert.equal(ledger.rows[0].amount, "69.60");
    });
  },
);

test(
  "AC-R-GUEST: sin ledger; mark-done idempotente",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const admin = await seedUser(c);
      await c.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [admin]);
      const { orderId, paymentId } = await seedPaidOrder(c, {
        currency: "BOB",
        total: "20.00",
        fx: "6.960000",
        userId: null,
        method: "qr_bob",
      });
      const refund = await createRefund(c, {
        orderId,
        paymentId,
        requestedBy: null,
      });
      assert.equal(refund.destination, "original_method");
      assert.equal(refund.status, "requested");
      const ledger = await c.query(
        `SELECT 1 FROM wallet_ledger WHERE refund_id = $1`,
        [refund.refundId],
      );
      assert.equal(ledger.rowCount, 0);

      const first = await adminMarkRefundDone(c, {
        refundId: refund.refundId,
        adminUserId: admin,
        externalRef: "BANK-1",
        ip: "127.0.0.1",
      });
      assert.equal(first.alreadyDone, false);
      const second = await adminMarkRefundDone(c, {
        refundId: refund.refundId,
        adminUserId: admin,
        externalRef: "BANK-1",
        ip: "127.0.0.1",
      });
      assert.equal(second.alreadyDone, true);
    });
  },
);
