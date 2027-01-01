/**
 * U2/T4 — wallet BOB y USD: TX paid+debit+job, conversión Bs con fx congelado,
 * saldo insuficiente sin escrituras, guest/deshabilitada y carrera doble gasto.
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
  INSUFFICIENT_WALLET,
  ORDER_NOT_FOUND,
  PAYMENT_METHOD_DISABLED,
  WALLET_NOT_FOR_GUEST,
} from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { payWithWallet } from "../../src/features/payments/lib/confirm-payment.ts";
import { createPayment } from "../../src/features/payments/lib/create-payment.ts";
import { confirmPayment } from "../../src/features/payments/lib/confirm-payment.ts";
import { startPaymentInTx } from "../../src/features/payments/lib/start-payment.ts";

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

async function enableWallet(c: PoolClient): Promise<void> {
  await c.query(
    `UPDATE payment_methods SET is_enabled = true WHERE code = 'wallet'`,
  );
}

async function seedUser(
  c: PoolClient,
  balance = "100.00",
): Promise<string> {
  const email = `w-${randomUUID().slice(0, 8)}@example.com`;
  const row = await c.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role) VALUES ($1, 'x', 'customer') RETURNING id`,
    [email],
  );
  const userId = row.rows[0].id;
  await c.query(
    `INSERT INTO wallets (user_id, balance_usd) VALUES ($1, $2::numeric)`,
    [userId, balance],
  );
  return userId;
}

async function seedOrder(
  c: PoolClient,
  opts: {
    currency: "BOB" | "USD";
    total: string;
    userId: string | null;
  },
): Promise<string> {
  const hash = createHash("sha256").update(randomUUID()).digest();
  const ins = await c.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, expires_at,
       price_audience, fx_rate_to_bob
     ) VALUES (
       $1, $2, $3, $4, 'pending_payment',
       $5, $6::numeric, 0, $6::numeric, now() + interval '20 minutes',
       'client', '6.960000'
     ) RETURNING id`,
    [
      opts.userId,
      opts.userId ? null : `g-${randomUUID().slice(0, 8)}@example.com`,
      opts.userId ? "customer" : "guest",
      hash,
      opts.currency,
      opts.total,
    ],
  );
  return ins.rows[0].id;
}

const gated = !isHappyPathAvailable();

test(
  "wallet BOB: paid + purchase_debit + job order.paid en misma TX",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      await enableWallet(c);
      const userId = await seedUser(c, "50.00");
      const orderId = await seedOrder(c, {
        currency: "BOB",
        total: "12.50",
        userId,
      });
      const result = await payWithWallet(c, {
        orderId,
        userId,
        quotedAmount: "12.50",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        correlationId: "corr-wallet-ok",
      });
      assert.equal(result.alreadyConfirmed, false);

      const order = await c.query<{ status: string; paid_at: Date | string | null }>(
        `SELECT status, paid_at FROM orders WHERE id = $1`,
        [orderId],
      );
      assert.equal(order.rows[0].status, "paid");
      assert.notEqual(order.rows[0].paid_at, null, "paid_at se setea al confirmar");

      const wallet = await c.query<{ balance: string }>(
        `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
        [userId],
      );
      assert.equal(wallet.rows[0].balance, "48.20");

      const ledger = await c.query<{ entry_type: string; amount: string }>(
        `SELECT entry_type, amount_usd::text AS amount FROM wallet_ledger WHERE payment_id = $1`,
        [result.paymentId],
      );
      assert.equal(ledger.rows.length, 1);
      assert.equal(ledger.rows[0].entry_type, "purchase_debit");
      assert.equal(ledger.rows[0].amount, "-1.80");

      const job = await c.query<{ dedup_key: string; queue: string; type: string }>(
        `SELECT dedup_key, queue, type FROM jobs WHERE dedup_key = $1`,
        [`order.paid:${orderId}`],
      );
      assert.equal(job.rows.length, 1);
      assert.equal(job.rows[0].queue, "post_payment");
      assert.equal(job.rows[0].type, "order.paid");
    });
  },
);

test(
  "wallet USD: saldo justo, debita orders.total en USD y confirma pedido",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      await enableWallet(c);
      const userId = await seedUser(c, "5.00");
      const orderId = await seedOrder(c, {
        currency: "USD",
        total: "5.00",
        userId,
      });
      const result = await payWithWallet(c, {
        orderId,
        userId,
        quotedAmount: "5.00",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        correlationId: "corr-wallet-usd-ok",
      });
      assert.equal(result.alreadyConfirmed, false);

      const payment = await c.query<{
        method_code: string;
        status: string;
        currency: string;
        amount_expected: string;
        amount_bob: string;
      }>(
        `SELECT method_code, status, currency,
                amount_expected::text AS amount_expected,
                amount_bob::text AS amount_bob
         FROM payments WHERE id = $1`,
        [result.paymentId],
      );
      assert.deepEqual(payment.rows[0], {
        method_code: "wallet",
        status: "confirmed",
        currency: "USD",
        amount_expected: "5.00000000",
        amount_bob: "34.80",
      });

      const order = await c.query<{ status: string }>(
        `SELECT status FROM orders WHERE id = $1`,
        [orderId],
      );
      assert.equal(order.rows[0].status, "paid");

      const wallet = await c.query<{ balance: string }>(
        `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
        [userId],
      );
      assert.equal(wallet.rows[0].balance, "0.00");

      const ledger = await c.query<{
        entry_type: string;
        amount: string;
        order_id: string;
      }>(
        `SELECT entry_type, amount_usd::text AS amount, order_id
         FROM wallet_ledger WHERE payment_id = $1`,
        [result.paymentId],
      );
      assert.equal(ledger.rows.length, 1);
      assert.equal(ledger.rows[0].entry_type, "purchase_debit");
      assert.equal(ledger.rows[0].amount, "-5.00");
      assert.equal(ledger.rows[0].order_id, orderId);

      const job = await c.query(
        `SELECT 1 FROM jobs WHERE dedup_key = $1`,
        [`order.paid:${orderId}`],
      );
      assert.equal(job.rowCount, 1);
    });
  },
);

test(
  "wallet: guest rechazado y wallet deshabilitada sin escrituras",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      await enableWallet(c);
      const userId = await seedUser(c, "100.00");

      const guestOrder = await seedOrder(c, {
        currency: "USD",
        total: "5.00",
        userId: null,
      });
      await assert.rejects(
        () =>
          createPayment(c, {
            orderId: guestOrder,
            methodCode: "wallet",
            quotedAmount: "5.00",
            quotedCurrency: "USD",
            userId: null,
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
            correlationId: "corr-guest",
          }),
        (e: unknown) =>
          e instanceof BusinessError && e.code === WALLET_NOT_FOR_GUEST,
      );
      const startedGuest = await startPaymentInTx(c, {
        orderId: guestOrder,
        publicCode: "ORD-GUEST",
        amount: "5.00",
        currency: "USD",
        buyerType: "guest",
        userId: null,
        priceAudience: "client",
        fxRateToBob: "6.960000",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        methodCode: "wallet",
        correlationId: "corr-start-guest",
      });
      assert.deepEqual(startedGuest, {
        ok: false,
        code: WALLET_NOT_FOR_GUEST,
        retryable: false,
      });

      await c.query(
        `UPDATE payment_methods SET is_enabled = false WHERE code = 'wallet'`,
      );
      const orderId = await seedOrder(c, {
        currency: "USD",
        total: "5.00",
        userId,
      });
      await assert.rejects(
        () =>
          payWithWallet(c, {
            orderId,
            userId,
            quotedAmount: "5.00",
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
            correlationId: "corr-wallet-disabled",
          }),
        (e: unknown) =>
          e instanceof BusinessError && e.code === PAYMENT_METHOD_DISABLED,
      );
      const counts = await c.query<{
        payments: number;
        ledger: number;
        paid_jobs: number;
        order_status: string;
      }>(
        `SELECT
           (SELECT count(*)::int FROM payments WHERE order_id = $1) AS payments,
           (SELECT count(*)::int FROM wallet_ledger WHERE order_id = $1) AS ledger,
           (SELECT count(*)::int FROM jobs WHERE dedup_key = $2) AS paid_jobs,
           (SELECT status FROM orders WHERE id = $1) AS order_status`,
        [orderId, `order.paid:${orderId}`],
      );
      assert.deepEqual(counts.rows[0], {
        payments: 0,
        ledger: 0,
        paid_jobs: 0,
        order_status: "pending_payment",
      });
      const wallet = await c.query<{ balance: string }>(
        `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
        [userId],
      );
      assert.equal(wallet.rows[0].balance, "100.00");
    });
  },
);

test(
  "wallet insuficiente (USD y BOB): INSUFFICIENT_WALLET sin escrituras y TX usable",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      await enableWallet(c);
      const userId = await seedUser(c, "4.99");
      const usdOrder = await seedOrder(c, {
        currency: "USD",
        total: "5.00",
        userId,
      });
      await assert.rejects(
        () =>
          payWithWallet(c, {
            orderId: usdOrder,
            userId,
            quotedAmount: "5.00",
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
            correlationId: "corr-ins-usd",
          }),
        (e: unknown) =>
          e instanceof BusinessError && e.code === INSUFFICIENT_WALLET,
      );
      // La TX del caller debe seguir usable tras el ROLLBACK TO SAVEPOINT.
      const ping = await c.query<{ ok: number }>(`SELECT 1 AS ok`);
      assert.equal(ping.rows[0].ok, 1);

      const bobOrder = await seedOrder(c, {
        currency: "BOB",
        total: "34.80",
        userId,
      });
      await assert.rejects(
        () =>
          payWithWallet(c, {
            orderId: bobOrder,
            userId,
            quotedAmount: "34.80",
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
            correlationId: "corr-ins-bob",
          }),
        (e: unknown) =>
          e instanceof BusinessError && e.code === INSUFFICIENT_WALLET,
      );

      for (const orderId of [usdOrder, bobOrder]) {
        const counts = await c.query<{
          payments: number;
          ledger: number;
          paid_jobs: number;
          order_status: string;
        }>(
          `SELECT
             (SELECT count(*)::int FROM payments WHERE order_id = $1) AS payments,
             (SELECT count(*)::int FROM wallet_ledger WHERE order_id = $1) AS ledger,
             (SELECT count(*)::int FROM jobs WHERE dedup_key = $2) AS paid_jobs,
             (SELECT status FROM orders WHERE id = $1) AS order_status`,
          [orderId, `order.paid:${orderId}`],
        );
        assert.deepEqual(counts.rows[0], {
          payments: 0,
          ledger: 0,
          paid_jobs: 0,
          order_status: "pending_payment",
        });
      }
      const wallet = await c.query<{ balance: string }>(
        `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
        [userId],
      );
      assert.equal(wallet.rows[0].balance, "4.99");
    });
  },
);

test(
  "payWithWallet: pedido inexistente → ORDER_NOT_FOUND",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      await enableWallet(c);
      const userId = await seedUser(c, "100.00");
      await assert.rejects(
        () =>
          payWithWallet(c, {
            orderId: randomUUID(),
            userId,
            quotedAmount: "5.00",
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
            correlationId: "corr-missing-order",
          }),
        (e: unknown) =>
          e instanceof BusinessError && e.code === ORDER_NOT_FOUND,
      );
    });
  },
);

test(
  "carrera: dos payWithWallet concurrentes → un paid, un fallo",
  { skip: gated },
  async () => {
    const pool = await testPool();
    const clientSetup = await pool.connect();
    let userId = "";
    let orderId = "";
    try {
      await clientSetup.query("BEGIN");
      await enableWallet(clientSetup);
      userId = await seedUser(clientSetup, "3.00");
      orderId = await seedOrder(clientSetup, {
        currency: "BOB",
        total: "15.00",
        userId,
      });
      await clientSetup.query("COMMIT");
    } catch (e) {
      await clientSetup.query("ROLLBACK");
      throw e;
    } finally {
      clientSetup.release();
    }

    const run = async () => {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        const result = await payWithWallet(c, {
          orderId,
          userId,
          quotedAmount: "15.00",
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          correlationId: `corr-race-${randomUUID()}`,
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
    const wins = [a, b].filter((x) => x.ok).length;
    const fails = [a, b].filter((x) => !x.ok).length;
    assert.equal(wins, 1, "exactamente un cobro");
    assert.equal(fails, 1, "exactamente un rechazo");

    const check = await pool.connect();
    try {
      const order = await check.query<{ status: string }>(
        `SELECT status FROM orders WHERE id = $1`,
        [orderId],
      );
      assert.equal(order.rows[0].status, "paid");
      const wallet = await check.query<{ balance: string }>(
        `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
        [userId],
      );
      assert.equal(wallet.rows[0].balance, "0.84");
      const jobs = await check.query(
        `SELECT 1 FROM jobs WHERE dedup_key = $1`,
        [`order.paid:${orderId}`],
      );
      assert.equal(jobs.rowCount, 1);
      // ledger es append-only: no DELETE. Datos de carrera quedan en playnex_test (efímeros).
    } finally {
      check.release();
    }
  },
);

test(
  "carrera USD: dos payWithWallet concurrentes sobre distinto pedido → un cobro",
  { skip: gated },
  async () => {
    const pool = await testPool();
    const clientSetup = await pool.connect();
    let userId = "";
    let orderA = "";
    let orderB = "";
    try {
      await clientSetup.query("BEGIN");
      await enableWallet(clientSetup);
      userId = await seedUser(clientSetup, "5.00");
      orderA = await seedOrder(clientSetup, {
        currency: "USD",
        total: "5.00",
        userId,
      });
      orderB = await seedOrder(clientSetup, {
        currency: "USD",
        total: "5.00",
        userId,
      });
      await clientSetup.query("COMMIT");
    } catch (e) {
      await clientSetup.query("ROLLBACK");
      throw e;
    } finally {
      clientSetup.release();
    }

    const run = async (orderId: string) => {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        const result = await payWithWallet(c, {
          orderId,
          userId,
          quotedAmount: "5.00",
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          correlationId: `corr-race-usd-${randomUUID()}`,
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

    const [a, b] = await Promise.all([run(orderA), run(orderB)]);
    const wins = [a, b].filter((x) => x.ok).length;
    const fails = [a, b].filter((x) => !x.ok).length;
    assert.equal(wins, 1, "exactamente un cobro");
    assert.equal(fails, 1, "exactamente un rechazo");
    const failed = [a, b].filter((x) => !x.ok);
    assert.equal(failed.length, 1);
    const err = "err" in failed[0] ? failed[0].err : undefined;
    assert.ok(err instanceof BusinessError);
    assert.equal(err.code, INSUFFICIENT_WALLET);

    const check = await pool.connect();
    try {
      const order = await check.query<{ id: string; status: string }>(
        `SELECT id, status FROM orders WHERE id = ANY($1::uuid[])`,
        [[orderA, orderB]],
      );
      const paid = order.rows.filter((r) => r.status === "paid");
      const pending = order.rows.filter((r) => r.status === "pending_payment");
      assert.equal(paid.length, 1);
      assert.equal(pending.length, 1);

      const wallet = await check.query<{ balance: string }>(
        `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
        [userId],
      );
      assert.equal(wallet.rows[0].balance, "0.00");

      const payments = await check.query(
        `SELECT 1 FROM payments WHERE order_id = ANY($1::uuid[])`,
        [[orderA, orderB]],
      );
      assert.equal(payments.rowCount, 1);

      const ledger = await check.query<{ entry_type: string; amount: string }>(
        `SELECT entry_type, amount_usd::text AS amount
         FROM wallet_ledger WHERE user_id = $1`,
        [userId],
      );
      assert.equal(ledger.rows.length, 1);
      assert.equal(ledger.rows[0].entry_type, "purchase_debit");
      assert.equal(ledger.rows[0].amount, "-5.00");

      const jobs = await check.query(
        `SELECT 1 FROM jobs
         WHERE dedup_key = ANY($1::text[])`,
        [[`order.paid:${orderA}`, `order.paid:${orderB}`]],
      );
      assert.equal(jobs.rowCount, 1);
    } finally {
      check.release();
    }
  },
);

test(
  "confirm idempotente: segunda confirmación no doble-job",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      await enableWallet(c);
      const userId = await seedUser(c, "30.00");
      const orderId = await seedOrder(c, {
        currency: "BOB",
        total: "10.00",
        userId,
      });
      const first = await payWithWallet(c, {
        orderId,
        userId,
        quotedAmount: "10.00",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        correlationId: "corr-idemp-1",
      });
      const firstOrder = await c.query<{ paid_at: Date | string | null }>(
        `SELECT paid_at FROM orders WHERE id = $1`,
        [orderId],
      );
      assert.notEqual(firstOrder.rows[0].paid_at, null);
      const second = await confirmPayment(c, {
        paymentId: first.paymentId,
        amountReceived: "10.00",
      });
      assert.equal(second.alreadyConfirmed, true);
      const secondOrder = await c.query<{ paid_at: Date | string | null }>(
        `SELECT paid_at FROM orders WHERE id = $1`,
        [orderId],
      );
      assert.notEqual(secondOrder.rows[0].paid_at, null);
      assert.deepEqual(
        secondOrder.rows[0].paid_at,
        firstOrder.rows[0].paid_at,
        "re-confirmar no cambia paid_at",
      );
      const jobs = await c.query(
        `SELECT 1 FROM jobs WHERE dedup_key = $1`,
        [`order.paid:${orderId}`],
      );
      assert.equal(jobs.rowCount, 1);
    });
  },
);
