/**
 * U4 — QR manual admin confirm idempotente + audit.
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
  adminConfirmQrBobPayment,
  ManualQrBobAdapter,
} from "../../src/features/payments/lib/qr-bob.ts";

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

const gated = !isHappyPathAvailable();

test("ManualQrBobAdapter createPaymentIntent", async () => {
  const adapter = new ManualQrBobAdapter();
  const intent = await adapter.createPaymentIntent({
    paymentId: "11111111-1111-1111-1111-111111111111",
    amountBob: "10.00",
  });
  assert.match(intent.displayPayload, /^QR_BOB\|10\.00\|/);
  assert.equal(await adapter.queryStatus(intent.providerRef), "pending");
});

test(
  "admin confirm QR idempotente + audit_log",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c: PoolClient) => {
      await c.query(
        `UPDATE payment_methods SET is_enabled = true WHERE code = 'qr_bob'`,
      );
      const admin = await c.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, role) VALUES ($1,'x','admin') RETURNING id`,
        [`qa-${randomUUID().slice(0, 8)}@ex.com`],
      );
      const adminId = admin.rows[0].id;
      const hash = createHash("sha256").update(randomUUID()).digest();
      const order = await c.query<{ id: string }>(
        `INSERT INTO orders (
           guest_email, buyer_type, access_token_hash, status,
           currency, subtotal, discount_total, total, expires_at,
           price_audience, fx_rate_to_bob
         ) VALUES (
           $1, 'guest', $2, 'pending_payment',
           'BOB', 15, 0, 15, now() + interval '20 minutes',
           'client', '6.960000'
         ) RETURNING id`,
        [`g-${randomUUID().slice(0, 8)}@ex.com`, hash],
      );
      const pay = await c.query<{ id: string }>(
        `INSERT INTO payments (
           order_id, method_code, status, currency, amount_expected, amount_bob
         ) VALUES ($1, 'qr_bob', 'pending', 'BOB', 15, 15) RETURNING id`,
        [order.rows[0].id],
      );
      const first = await adminConfirmQrBobPayment(c, {
        paymentId: pay.rows[0].id,
        adminUserId: adminId,
        ip: "127.0.0.1",
      });
      assert.equal(first.alreadyConfirmed, false);
      const second = await adminConfirmQrBobPayment(c, {
        paymentId: pay.rows[0].id,
        adminUserId: adminId,
        ip: "127.0.0.1",
      });
      assert.equal(second.alreadyConfirmed, true);
      const audits = await c.query(
        `SELECT 1 FROM audit_log WHERE action = 'payments.qr_bob.confirm' AND entity_id = $1`,
        [pay.rows[0].id],
      );
      assert.ok((audits.rowCount ?? 0) >= 1);
      const jobs = await c.query(
        `SELECT 1 FROM jobs WHERE dedup_key = $1`,
        [`order.paid:${order.rows[0].id}`],
      );
      assert.equal(jobs.rowCount, 1);
    });
  },
);

test(
  "admin QR sobre pedido expirado registra late_confirmed y responde ok con lateConfirmationId (sin 409)",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c: PoolClient) => {
      await c.query(`UPDATE payment_methods SET is_enabled = true WHERE code = 'qr_bob'`);
      const admin = await c.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, role) VALUES ($1,'x','admin') RETURNING id`,
        [`qa-${randomUUID().slice(0, 8)}@ex.com`],
      );
      const adminId = admin.rows[0].id;
      const hash = createHash("sha256").update(randomUUID()).digest();
      const order = await c.query<{ id: string }>(
        `INSERT INTO orders (
           guest_email, buyer_type, access_token_hash, status,
           currency, subtotal, discount_total, total, expires_at,
           price_audience, fx_rate_to_bob
         ) VALUES (
           $1, 'guest', $2, 'pending_payment',
           'BOB', 15, 0, 15, now() - interval '10 minutes',
           'client', '6.960000'
         ) RETURNING id`,
        [`g-${randomUUID().slice(0, 8)}@ex.com`, hash],
      );
      const orderId = order.rows[0].id;
      const pay = await c.query<{ id: string }>(
        `INSERT INTO payments (
           order_id, method_code, status, currency, amount_expected, amount_bob
         ) VALUES ($1, 'qr_bob', 'pending', 'BOB', 15, 15) RETURNING id`,
        [orderId],
      );
      const paymentId = pay.rows[0].id;

      const result = await adminConfirmQrBobPayment(c, {
        paymentId,
        adminUserId: adminId,
        ip: "127.0.0.1",
      });
      assert.equal(result.alreadyConfirmed, false);
      assert.equal(result.outcome, "late_confirmed");
      assert.ok(result.lateConfirmationId);

      const payment = await c.query<{ status: string }>(
        `SELECT status FROM payments WHERE id = $1`,
        [paymentId],
      );
      assert.equal(payment.rows[0]?.status, "late_confirmed");
      const jobs = await c.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [`order.paid:${orderId}`]);
      assert.equal(jobs.rowCount, 0);
      const late = await c.query<{ status: string; reason: string }>(
        `SELECT status, reason FROM payment_late_confirmations WHERE id = $1`,
        [result.lateConfirmationId],
      );
      assert.equal(late.rows[0]?.status, "open");
      assert.equal(late.rows[0]?.reason, "effective_expired");
    });
  },
);
