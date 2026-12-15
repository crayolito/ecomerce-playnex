/**
 * U6 — poll backup: sin credenciales no escanea; con credenciales aplica el
 * mismo clasificador que el webhook (spec `pagos-montos`, AC-MON-14/16).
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
import type { BinanceQueryOrderResult } from "../../src/features/payments/lib/binance-client.ts";
import { pollPendingBinancePayments } from "../../src/features/payments/lib/binance-poll.ts";

const FAKE_ENV = {
  BINANCE_PAY_API_KEY: "k",
  BINANCE_PAY_API_SECRET: "s",
  BINANCE_PAY_MERCHANT_ID: "m",
  BINANCE_PAY_WEBHOOK_PUBLIC_KEY: "-----BEGIN PUBLIC KEY-----\nM\n-----END PUBLIC KEY-----",
};

test("poll sin env → scanned 0 (no stub PAID)", async () => {
  const fakeDb = {
    query: async () => {
      throw new Error("no debe consultar BD sin config");
    },
  };
  const result = await pollPendingBinancePayments({
    db: fakeDb as never,
    env: {},
  });
  assert.deepEqual(result, { scanned: 0, confirmed: 0, skipped: 0 });
});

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

function queryOf(input?: {
  status?: string;
  amount?: string | null;
}): BinanceQueryOrderResult {
  return {
    status: input?.status ?? "PAID",
    fiatCurrency: "USD",
    fiatAmount: input?.amount === undefined ? "10.00000000" : input.amount,
    totalFee: null,
    raw: {},
  };
}

/** Deja el lote del poll determinista: apaga pendientes de otras corridas. */
async function retireOtherPending(pool: Pool): Promise<void> {
  await pool.query(
    `UPDATE payments SET status = 'expired', updated_at = now()
     WHERE method_code = 'binance_pay' AND status = 'pending'`,
  );
}

async function seedPendingPayment(pool: Pool): Promise<{
  orderId: string;
  paymentId: string;
  providerRef: string;
}> {
  const hash = createHash("sha256").update(randomUUID()).digest();
  const order = await pool.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, expires_at,
       price_audience, fx_rate_to_bob
     ) VALUES (
       NULL, $1, 'guest', $2, 'pending_payment',
       'USD', '10.00'::numeric, 0, '10.00'::numeric, now() + interval '20 minutes',
       'client', '6.960000'
     ) RETURNING id`,
    [`poll-${randomUUID().slice(0, 8)}@example.com`, hash],
  );
  const orderId = order.rows[0].id;
  const providerRef = `prepay-${randomUUID()}`;
  const payment = await pool.query<{ id: string }>(
    `INSERT INTO payments (
       order_id, method_code, status, currency, amount_expected, amount_bob, provider_ref
     ) VALUES (
       $1, 'binance_pay', 'pending', 'USD', '10.00000000'::numeric, '69.60'::numeric, $2
     ) RETURNING id`,
    [orderId, providerRef],
  );
  return { orderId, paymentId: payment.rows[0].id, providerRef };
}

const gated = !isHappyPathAvailable();

test(
  "AC-MON-01/14: poll con monto idéntico confirma (regresión del shape real)",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await retireOtherPending(pool);
    const seeded = await seedPendingPayment(pool);

    const result = await pollPendingBinancePayments({
      db: pool,
      env: FAKE_ENV,
      queryOrder: async () => queryOf(),
    });

    assert.deepEqual(result, { scanned: 1, confirmed: 1, skipped: 0 });
    const payment = await pool.query<{ status: string }>(
      `SELECT status FROM payments WHERE id = $1`,
      [seeded.paymentId],
    );
    assert.equal(payment.rows[0].status, "confirmed");
    const jobs = await pool.query(
      `SELECT 1 FROM jobs WHERE dedup_key = $1`,
      [`order.paid:${seeded.orderId}`],
    );
    assert.equal(jobs.rowCount, 1);
  },
);

test(
  "AC-MON-14: poll con monto distinto deja el pago en revisión y no confirma",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await retireOtherPending(pool);
    const seeded = await seedPendingPayment(pool);

    const result = await pollPendingBinancePayments({
      db: pool,
      env: FAKE_ENV,
      queryOrder: async () => queryOf({ amount: "9.99999999" }),
    });

    assert.deepEqual(result, { scanned: 1, confirmed: 0, skipped: 1 });
    const payment = await pool.query<{
      status: string;
      failure_reason: string | null;
      amount_received: string | null;
    }>(
      `SELECT status, failure_reason, amount_received::text AS amount_received
       FROM payments WHERE id = $1`,
      [seeded.paymentId],
    );
    assert.equal(payment.rows[0].status, "mismatch");
    assert.equal(payment.rows[0].failure_reason, "PAYMENT_AMOUNT_MISMATCH");
    assert.equal(payment.rows[0].amount_received, null);
    const jobs = await pool.query(
      `SELECT 1 FROM jobs WHERE dedup_key = $1`,
      [`order.paid:${seeded.orderId}`],
    );
    assert.equal(jobs.rowCount, 0);
  },
);

test(
  "AC-MON-14: poll con estado no PAID no toca el pago",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await retireOtherPending(pool);
    const seeded = await seedPendingPayment(pool);

    const result = await pollPendingBinancePayments({
      db: pool,
      env: FAKE_ENV,
      queryOrder: async () => queryOf({ status: "PENDING" }),
    });

    assert.deepEqual(result, { scanned: 1, confirmed: 0, skipped: 1 });
    const payment = await pool.query<{ status: string }>(
      `SELECT status FROM payments WHERE id = $1`,
      [seeded.paymentId],
    );
    assert.equal(payment.rows[0].status, "pending");
  },
);

test(
  "poll con pago tardío cuenta skipped, no confirmed",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (client) => {
      await client.query(
        `UPDATE payments SET status = 'expired', updated_at = now()
          WHERE method_code = 'binance_pay' AND status = 'pending'`,
      );
      const hash = createHash("sha256").update(randomUUID()).digest();
      const order = await client.query<{ id: string }>(
        `INSERT INTO orders (
           user_id, guest_email, buyer_type, access_token_hash, status,
           currency, subtotal, discount_total, total, expires_at,
           price_audience, fx_rate_to_bob
         ) VALUES (
           NULL, $1, 'guest', $2, 'pending_payment',
           'USD', '10.00'::numeric, 0, '10.00'::numeric, now() - interval '10 minutes',
           'client', '6.960000'
         ) RETURNING id`,
        [`poll-late-${randomUUID().slice(0, 8)}@example.com`, hash],
      );
      const orderId = order.rows[0].id;
      const providerRef = `prepay-${randomUUID()}`;
      const payment = await client.query<{ id: string }>(
        `INSERT INTO payments (
           order_id, method_code, status, currency, amount_expected, amount_bob, provider_ref
         ) VALUES (
           $1, 'binance_pay', 'pending', 'USD', '10.00000000'::numeric, '69.60'::numeric, $2
         ) RETURNING id`,
        [orderId, providerRef],
      );
      const paymentId = payment.rows[0].id;

      // Wrapper sin `connect`: el poll no abre TX propia y hereda la del test (ROLLBACK).
      const dbInTx = {
        query: (text: string, params?: unknown[]) => client.query(text, params),
      };
      const result = await pollPendingBinancePayments({
        db: dbInTx as unknown as Pool,
        env: FAKE_ENV,
        queryOrder: async () => queryOf(),
      });

      assert.deepEqual(result, { scanned: 1, confirmed: 0, skipped: 1 });
      const row = await client.query<{ status: string }>(
        `SELECT status FROM payments WHERE id = $1`,
        [paymentId],
      );
      assert.equal(row.rows[0]?.status, "late_confirmed");
      const late = await client.query<{ status: string; source: string }>(
        `SELECT status, source FROM payment_late_confirmations WHERE payment_id = $1`,
        [paymentId],
      );
      assert.deepEqual(late.rows[0], { status: "open", source: "poll" });
      const jobs = await client.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [`order.paid:${orderId}`]);
      assert.equal(jobs.rowCount, 0);
    });
  },
);
