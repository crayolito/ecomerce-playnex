/**
 * AC-LP-15: el flujo de confirmación normal no cambia.
 */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { confirmPayment } from "../../src/features/payments/lib/confirm-payment.ts";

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

const gated = !isHappyPathAvailable();
const NOW = new Date("2026-12-15T12:00:00.000Z");

test(
  "confirmación pagable mantiene confirmed+paid+job y no crea caso tardío",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const hash = createHash("sha256").update(randomUUID()).digest();
      const order = await c.query<{ id: string }>(
        `INSERT INTO orders (
           guest_email, buyer_type, access_token_hash, status, currency,
           subtotal, discount_total, total, expires_at, price_audience, fx_rate_to_bob
         ) VALUES ($1, 'guest', $2, 'pending_payment', 'BOB', 12, 0, 12, $3, 'client', '6.960000')
         RETURNING id`,
        [
          `reg-${randomUUID().slice(0, 8)}@example.com`,
          hash,
          new Date(NOW.getTime() + 60_000).toISOString(),
        ],
      );
      const orderId = order.rows[0]!.id;
      const pay = await c.query<{ id: string }>(
        `INSERT INTO payments (order_id, method_code, status, currency, amount_expected, amount_bob)
         VALUES ($1, 'qr_bob', 'pending', 'BOB', 12, 12) RETURNING id`,
        [orderId],
      );
      const paymentId = pay.rows[0]!.id;
      const result = await confirmPayment(c, {
        paymentId,
        amountReceived: "12.00",
        clock: { now: () => NOW },
      });
      assert.equal(result.outcome, "confirmed");
      assert.equal(result.alreadyConfirmed, false);
      assert.equal(result.lateConfirmationId, null);
      const rows = await c.query<{ pstatus: string; ostatus: string }>(
        `SELECT p.status AS pstatus, o.status AS ostatus
           FROM payments p JOIN orders o ON o.id = p.order_id
          WHERE p.id = $1`,
        [paymentId],
      );
      assert.equal(rows.rows[0]?.pstatus, "confirmed");
      assert.equal(rows.rows[0]?.ostatus, "paid");
      const jobs = await c.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [
        `order.paid:${orderId}`,
      ]);
      assert.equal(jobs.rowCount, 1);
      const late = await c.query(
        `SELECT 1 FROM payment_late_confirmations WHERE payment_id = $1`,
        [paymentId],
      );
      assert.equal(late.rowCount, 0);
      const audits = await c.query(
        `SELECT 1 FROM audit_log WHERE action = 'payments.late_confirmation.recorded' AND entity_id = $1`,
        [paymentId],
      );
      assert.equal(audits.rowCount, 0);
    });
  },
);
