/**
 * Fail-closed de Binance Pay (spec `pagos-montos`, AC-MON-14/16/17).
 *
 * Regresión que motivó el cambio: `payments.amount_expected` es `numeric(20,8)`
 * y llega como `"10.00000000"`; con el comparador de centavos el monto idéntico
 * daba falso y la confirmación era inalcanzable. Acá se ejerce la transición
 * real contra PostgreSQL: `MISMATCH` deja el pago en revisión y nunca entrega.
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
import { applyBinanceQueryToPayment } from "../../src/features/payments/lib/binance-apply-query.ts";
import type { BinanceQueryOrderResult } from "../../src/features/payments/lib/binance-client.ts";
import type { PaymentMismatchEvent } from "../../src/features/payments/lib/payment-mismatch-log.ts";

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
  currency?: string | null;
  amount?: string | null;
}): BinanceQueryOrderResult {
  return {
    status: input?.status ?? "PAID",
    fiatCurrency: input?.currency === undefined ? "USD" : input.currency,
    fiatAmount: input?.amount === undefined ? "10.00000000" : input.amount,
    totalFee: "999.00",
    raw: {},
  };
}

type Seeded = { orderId: string; paymentId: string; providerRef: string };

async function seedPayment(
  c: PoolClient,
  amountExpected = "10.00000000",
): Promise<Seeded> {
  const hash = createHash("sha256").update(randomUUID()).digest();
  const order = await c.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, expires_at,
       price_audience, fx_rate_to_bob
     ) VALUES (
       NULL, $1, 'guest', $2, 'pending_payment',
       'USD', '10.00'::numeric, 0, '10.00'::numeric, now() + interval '20 minutes',
       'client', '6.960000'
     ) RETURNING id`,
    [`montos-${randomUUID().slice(0, 8)}@example.com`, hash],
  );
  const orderId = order.rows[0].id;
  const providerRef = `prepay-${randomUUID()}`;
  const payment = await c.query<{ id: string }>(
    `INSERT INTO payments (
       order_id, method_code, status, currency, amount_expected, amount_bob, provider_ref
     ) VALUES (
       $1, 'binance_pay', 'pending', 'USD', $2::numeric, '69.60'::numeric, $3
     ) RETURNING id`,
    [orderId, amountExpected, providerRef],
  );
  return { orderId, paymentId: payment.rows[0].id, providerRef };
}

async function applyInTx(
  pool: Pool,
  input: {
    paymentId: string;
    query: BinanceQueryOrderResult;
    source?: "webhook" | "poll";
    onMismatch?: (event: PaymentMismatchEvent) => void;
  },
) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const result = await applyBinanceQueryToPayment(c, {
      paymentId: input.paymentId,
      query: input.query,
      source: input.source ?? "webhook",
      correlationId: `corr-${randomUUID()}`,
      rawConfirmation: { source: "test" },
      ...(input.onMismatch ? { onMismatch: input.onMismatch } : {}),
    });
    await c.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await c.query("ROLLBACK");
    } catch {
      /* original manda */
    }
    throw err;
  } finally {
    c.release();
  }
}

/** Seed en su propia TX (setup aislado del caso). */
async function seed(pool: Pool): Promise<Seeded> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const seeded = await seedPayment(c);
    await c.query("COMMIT");
    return seeded;
  } catch (err) {
    await c.query("ROLLBACK");
    throw err;
  } finally {
    c.release();
  }
}

type PaymentRow = {
  status: string;
  failure_reason: string | null;
  amount_received: string | null;
  currency: string;
};

async function readPayment(pool: Pool, paymentId: string): Promise<PaymentRow> {
  const r = await pool.query<PaymentRow>(
    `SELECT status, failure_reason,
            amount_received::text AS amount_received, currency
     FROM payments WHERE id = $1`,
    [paymentId],
  );
  return r.rows[0];
}

async function readOrder(
  pool: Pool,
  orderId: string,
): Promise<{ status: string; needs_attention: boolean }> {
  const r = await pool.query<{ status: string; needs_attention: boolean }>(
    `SELECT status, needs_attention FROM orders WHERE id = $1`,
    [orderId],
  );
  return r.rows[0];
}

async function countPaidJobs(pool: Pool, orderId: string): Promise<number> {
  const r = await pool.query(
    `SELECT 1 FROM jobs WHERE dedup_key = $1`,
    [`order.paid:${orderId}`],
  );
  return r.rowCount ?? 0;
}

const gated = !isHappyPathAvailable();

test(
  "AC-MON-01/14: monto idéntico en numeric(20,8) confirma (regresión)",
  { skip: gated },
  async () => {
    const pool = await testPool();
    const seeded = await seed(pool);

    const applied = await applyInTx(pool, {
      paymentId: seeded.paymentId,
      query: queryOf(),
    });
    assert.deepEqual(applied, {
      result: "MATCH",
      alreadyConfirmed: false,
      outcome: "confirmed",
      lateConfirmationId: null,
    });

    const payment = await readPayment(pool, seeded.paymentId);
    assert.equal(payment.status, "confirmed");
    assert.equal(payment.amount_received, "10.00000000");
    const order = await readOrder(pool, seeded.orderId);
    assert.equal(order.status, "paid");
    assert.equal(await countPaidJobs(pool, seeded.orderId), 1);
  },
);

test(
  "AC-MON-14: MISMATCH deja el pago en revisión y nunca entrega",
  { skip: gated },
  async () => {
    const pool = await testPool();
    const seeded = await seed(pool);

    const applied = await applyInTx(pool, {
      paymentId: seeded.paymentId,
      query: queryOf({ amount: "9.99999999" }),
    });
    assert.deepEqual(applied, {
      result: "MISMATCH",
      reason: "PAYMENT_AMOUNT_MISMATCH",
      transitioned: true,
    });

    const payment = await readPayment(pool, seeded.paymentId);
    assert.equal(payment.status, "mismatch");
    assert.equal(payment.failure_reason, "PAYMENT_AMOUNT_MISMATCH");
    assert.equal(payment.amount_received, null);

    const order = await readOrder(pool, seeded.orderId);
    assert.equal(order.status, "pending_payment");
    assert.equal(order.needs_attention, true);

    assert.equal(await countPaidJobs(pool, seeded.orderId), 0);
  },
);

test(
  "AC-MON-07/09: moneda y monto ilegible usan su propio motivo",
  { skip: gated },
  async () => {
    const pool = await testPool();
    const seeded = await seed(pool);

    const applied = await applyInTx(pool, {
      paymentId: seeded.paymentId,
      query: queryOf({ currency: "USDT" }),
    });
    assert.deepEqual(applied, {
      result: "MISMATCH",
      reason: "PAYMENT_CURRENCY_MISMATCH",
      transitioned: true,
    });
    assert.equal(
      (await readPayment(pool, seeded.paymentId)).failure_reason,
      "PAYMENT_CURRENCY_MISMATCH",
    );
  },
);

test(
  "AC-MON-14: NOT_YET no toca nada y no encola order.paid",
  { skip: gated },
  async () => {
    const pool = await testPool();
    const seeded = await seed(pool);

    const applied = await applyInTx(pool, {
      paymentId: seeded.paymentId,
      query: queryOf({ status: "PAY_SUCCESS" }),
    });
    assert.deepEqual(applied, { result: "NOT_YET" });

    const payment = await readPayment(pool, seeded.paymentId);
    assert.equal(payment.status, "pending");
    assert.equal(payment.failure_reason, null);
    assert.equal(payment.amount_received, null);
    const order = await readOrder(pool, seeded.orderId);
    assert.equal(order.status, "pending_payment");
    assert.equal(order.needs_attention, false);
    assert.equal(await countPaidJobs(pool, seeded.orderId), 0);
  },
);

test(
  "AC-MON-14/17: replay converge y cada MISMATCH deja log sin PII",
  { skip: gated },
  async () => {
    const pool = await testPool();
    const seeded = await seed(pool);

    const logged: PaymentMismatchEvent[] = [];
    const first = await applyInTx(pool, {
      paymentId: seeded.paymentId,
      query: queryOf({ amount: "10.01" }),
      source: "poll",
      onMismatch: (event) => logged.push(event),
    });
    const second = await applyInTx(pool, {
      paymentId: seeded.paymentId,
      query: queryOf({ amount: "10.01" }),
      source: "poll",
      onMismatch: (event) => logged.push(event),
    });

    assert.equal(first.result, "MISMATCH");
    assert.equal(first.transitioned, true);
    assert.equal(second.result, "MISMATCH");
    // El estado no alterna ni se duplica la transición.
    assert.equal(second.transitioned, false);
    assert.equal((await readPayment(pool, seeded.paymentId)).status, "mismatch");
    assert.equal(await countPaidJobs(pool, seeded.orderId), 0);

    assert.equal(logged.length, 2, "cada MISMATCH emite su evento");
    const event = logged[0];
    assert.equal(event.paymentId, seeded.paymentId);
    assert.equal(event.orderId, seeded.orderId);
    assert.equal(event.methodCode, "binance_pay");
    assert.equal(event.currency, "USD");
    assert.equal(event.expected, "10.00000000");
    assert.equal(event.receivedRaw, "10.01");
    assert.equal(event.reason, "PAYMENT_AMOUNT_MISMATCH");
    assert.equal(event.source, "poll");
    assert.equal(event.providerRef, seeded.providerRef);
    assert.ok(event.correlationId.length > 0);
    // Sin datos personales ni cuerpos: solo identificadores y montos.
    assert.equal(JSON.stringify(event).includes("@"), false);
  },
);

test(
  "AC-MON-16: webhook+poll concurrentes con MISMATCH convergen a revisión",
  { skip: gated },
  async () => {
    const pool = await testPool();
    const seeded = await seed(pool);

    const run = (source: "webhook" | "poll") =>
      applyInTx(pool, {
        paymentId: seeded.paymentId,
        query: queryOf({ amount: "9.99" }),
        source,
      });
    const [a, b] = await Promise.all([run("webhook"), run("poll")]);

    assert.equal(a.result, "MISMATCH");
    assert.equal(b.result, "MISMATCH");
    const transitions = [a, b].filter(
      (x) => x.result === "MISMATCH" && x.transitioned,
    );
    assert.equal(transitions.length, 1, "una sola transición primaria");

    const payment = await readPayment(pool, seeded.paymentId);
    assert.equal(payment.status, "mismatch");
    const order = await readOrder(pool, seeded.orderId);
    assert.equal(order.status, "pending_payment");
    assert.equal(await countPaidJobs(pool, seeded.orderId), 0);
  },
);

test(
  "AC-MON-16: webhook+poll concurrentes con MATCH → un confirmed y un solo order.paid",
  { skip: gated },
  async () => {
    const pool = await testPool();
    const seeded = await seed(pool);

    const run = (source: "webhook" | "poll") =>
      applyInTx(pool, {
        paymentId: seeded.paymentId,
        query: queryOf(),
        source,
      });
    const [a, b] = await Promise.all([run("webhook"), run("poll")]);

    assert.equal(a.result, "MATCH");
    assert.equal(b.result, "MATCH");
    const primaries = [a, b].filter(
      (x) => x.result === "MATCH" && x.alreadyConfirmed === false,
    );
    assert.equal(primaries.length, 1, "exactamente una confirmación primaria");
    assert.equal(await countPaidJobs(pool, seeded.orderId), 1);
    assert.equal((await readPayment(pool, seeded.paymentId)).status, "confirmed");
    assert.equal((await readOrder(pool, seeded.orderId)).status, "paid");
  },
);

test("applyBinanceQueryToPayment MATCH sobre pedido expirado registra late_confirmed sin order.paid", async () => {
  const pool = await testPool();
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const hash = createHash("sha256").update(randomUUID()).digest();
    const order = await c.query<{ id: string }>(
      `INSERT INTO orders (
         user_id, guest_email, buyer_type, access_token_hash, status,
         currency, subtotal, discount_total, total, expires_at,
         price_audience, fx_rate_to_bob
       ) VALUES (
         NULL, $1, 'guest', $2, 'pending_payment',
         'USD', '10.00'::numeric, 0, '10.00'::numeric, now() - interval '10 minutes',
         'client', '6.960000'
       ) RETURNING id`,
      [`late-binance-${randomUUID().slice(0, 8)}@example.com`, hash],
    );
    const orderId = order.rows[0].id;
    const providerRef = `prepay-${randomUUID()}`;
    const payment = await c.query<{ id: string }>(
      `INSERT INTO payments (
         order_id, method_code, status, currency, amount_expected, amount_bob, provider_ref
       ) VALUES (
         $1, 'binance_pay', 'pending', 'USD', '10.00000000'::numeric, '69.60'::numeric, $2
       ) RETURNING id`,
      [orderId, providerRef],
    );
    const paymentId = payment.rows[0].id;

    const result = await applyBinanceQueryToPayment(c, {
      paymentId,
      query: queryOf(),
      source: "webhook",
      correlationId: `corr-${randomUUID()}`,
      rawConfirmation: { source: "test" },
    });
    assert.equal(result.result, "MATCH");
    assert.equal(result.outcome, "late_confirmed");
    assert.ok(result.lateConfirmationId);

    const payRow = await c.query<{ status: string; amount_received: string | null }>(
      `SELECT status, amount_received::text AS amount_received FROM payments WHERE id = $1`,
      [paymentId],
    );
    assert.equal(payRow.rows[0]?.status, "late_confirmed");
    assert.equal(payRow.rows[0]?.amount_received, "10.00000000");
    const jobs = await c.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [`order.paid:${orderId}`]);
    assert.equal(jobs.rowCount, 0);
    const late = await c.query<{ status: string; reason: string; source: string }>(
      `SELECT status, reason, source FROM payment_late_confirmations WHERE id = $1`,
      [result.lateConfirmationId],
    );
    assert.deepEqual(late.rows[0], { status: "open", reason: "effective_expired", source: "webhook" });
  } finally {
    try {
      await c.query("ROLLBACK");
    } catch {
      /* la TX ya pudo cerrarse */
    }
    c.release();
  }
});
