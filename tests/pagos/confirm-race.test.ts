/**
 * Carreras confirmPayment: doble confirm simultáneo + pago tardío post-expire.
 * Hipótesis auditoría: expiración + release sin filtro + confirm tardío/concurrente
 * → pedido paid con stock revendido.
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
} from "../../scripts/pg-test-harness.mjs";
import { ORDER_NOT_PAYABLE } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { confirmPayment } from "../../src/features/payments/lib/confirm-payment.ts";
import { createPayment } from "../../src/features/payments/lib/create-payment.ts";
import { expireOrder } from "../../src/features/checkout/lib/expire-order.ts";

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

async function enableQr(c: PoolClient): Promise<void> {
  await c.query(
    `UPDATE payment_methods SET is_enabled = true WHERE code = 'qr_bob'`,
  );
}

async function seedOrder(c: PoolClient, total = "12.00"): Promise<string> {
  const hash = createHash("sha256").update(randomUUID()).digest();
  const ins = await c.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, expires_at,
       price_audience, fx_rate_to_bob
     ) VALUES (
       NULL, $1, 'guest', $2, 'pending_payment',
       'BOB', $3::numeric, 0, $3::numeric, now() + interval '20 minutes',
       'client', '6.960000'
     ) RETURNING id`,
    [`race-${randomUUID().slice(0, 8)}@example.com`, hash, total],
  );
  return ins.rows[0].id;
}

const gated = !isHappyPathAvailable();

test(
  "carrera: dos confirmPayment simultáneos sobre el mismo pago → un paid, un alreadyConfirmed o rechazo",
  { skip: gated },
  async () => {
    const pool = await testPool();
    const setup = await pool.connect();
    let paymentId = "";
    let orderId = "";
    try {
      await setup.query("BEGIN");
      await enableQr(setup);
      orderId = await seedOrder(setup, "12.00");
      const payment = await createPayment(setup, {
        orderId,
        methodCode: "qr_bob",
        quotedAmount: "12.00",
        quotedCurrency: "BOB",
        userId: null,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        correlationId: `corr-c1-${randomUUID()}`,
      });
      paymentId = payment.paymentId;
      await setup.query("COMMIT");
    } catch (e) {
      await setup.query("ROLLBACK");
      throw e;
    } finally {
      setup.release();
    }

    const run = async () => {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        const result = await confirmPayment(c, {
          paymentId,
          amountReceived: "12.00",
          rawConfirmation: { source: "race-test" },
        });
        await c.query("COMMIT");
        return { ok: true as const, result };
      } catch (err) {
        try {
          await c.query("ROLLBACK");
        } catch {
          /* */
        }
        return { ok: false as const, err };
      } finally {
        c.release();
      }
    };

    const [a, b] = await Promise.all([run(), run()]);
    const successes = [a, b].filter((x) => x.ok);
    const firstConfirms = successes.filter(
      (x) => x.ok && x.result.alreadyConfirmed === false,
    );
    assert.equal(
      firstConfirms.length,
      1,
      "exactamente una confirmación primaria (alreadyConfirmed=false)",
    );
    assert.ok(
      successes.length === 2 ||
        (successes.length === 1 && [a, b].some((x) => !x.ok)),
      "la segunda es alreadyConfirmed o rechazo — nunca dos primarias",
    );

    const check = await pool.connect();
    try {
      const order = await check.query<{ status: string }>(
        `SELECT status FROM orders WHERE id = $1`,
        [orderId],
      );
      assert.equal(order.rows[0].status, "paid");
      const pay = await check.query<{ status: string }>(
        `SELECT status FROM payments WHERE id = $1`,
        [paymentId],
      );
      assert.equal(pay.rows[0].status, "confirmed");
      const jobs = await check.query(
        `SELECT 1 FROM jobs WHERE dedup_key = $1`,
        [`order.paid:${orderId}`],
      );
      assert.equal(jobs.rowCount, 1);
    } finally {
      check.release();
    }
  },
);

test(
  "pago tardío: confirmPayment tras expireOrder → late_confirmed y pedido queda expired",
  { skip: gated },
  async () => {
    const pool = await testPool();
    const setup = await pool.connect();
    let paymentId = "";
    let orderId = "";
    try {
      await setup.query("BEGIN");
      await enableQr(setup);
      orderId = await seedOrder(setup, "9.00");
      const payment = await createPayment(setup, {
        orderId,
        methodCode: "qr_bob",
        quotedAmount: "9.00",
        quotedCurrency: "BOB",
        userId: null,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        correlationId: `corr-late-${randomUUID()}`,
      });
      paymentId = payment.paymentId;
      const expired = await expireOrder(setup, orderId);
      assert.equal(expired.expired, true);
      await setup.query("COMMIT");
    } catch (e) {
      await setup.query("ROLLBACK");
      throw e;
    } finally {
      setup.release();
    }

    const c = await pool.connect();
    let lateId: string | null = null;
    try {
      await c.query("BEGIN");
      const result = await confirmPayment(c, {
        paymentId,
        amountReceived: "9.00",
        rawConfirmation: { source: "late" },
      });
      assert.equal(result.outcome, "late_confirmed");
      assert.equal(result.alreadyConfirmed, false);
      assert.ok(result.lateConfirmationId);
      lateId = result.lateConfirmationId;
      await c.query("COMMIT");
    } catch (err) {
      await c.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      c.release();
    }

    const check = await pool.connect();
    try {
      const order = await check.query<{ status: string; needs_attention: boolean }>(
        `SELECT status, needs_attention FROM orders WHERE id = $1`,
        [orderId],
      );
      assert.equal(order.rows[0].status, "expired");
      assert.equal(order.rows[0].needs_attention, true);
      const pay = await check.query<{ status: string }>(
        `SELECT status FROM payments WHERE id = $1`,
        [paymentId],
      );
      assert.equal(pay.rows[0].status, "late_confirmed");
      const late = await check.query<{ status: string; reason: string }>(
        `SELECT status, reason FROM payment_late_confirmations WHERE id = $1`,
        [lateId],
      );
      assert.equal(late.rows[0]?.status, "open");
      assert.equal(late.rows[0]?.reason, "order_expired");
      const jobs = await check.query(
        `SELECT 1 FROM jobs WHERE dedup_key = $1`,
        [`order.paid:${orderId}`],
      );
      assert.equal(jobs.rowCount, 0);
    } finally {
      check.release();
    }
  },
);
