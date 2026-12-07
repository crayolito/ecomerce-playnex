/**
 * U2 — wallet BOB: TX paid+debit+job; rechazo USD/guest; carrera doble gasto.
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
  FORBIDDEN,
  INSUFFICIENT_WALLET,
  WALLET_CURRENCY,
  WALLET_NOT_FOR_GUEST,
} from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { payWithWallet } from "../../src/features/payments/lib/confirm-payment.ts";
import { createPayment } from "../../src/features/payments/lib/create-payment.ts";
import { confirmPayment } from "../../src/features/payments/lib/confirm-payment.ts";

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
    `INSERT INTO wallets (user_id, balance) VALUES ($1, $2::numeric)`,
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

      const order = await c.query<{ status: string }>(
        `SELECT status FROM orders WHERE id = $1`,
        [orderId],
      );
      assert.equal(order.rows[0].status, "paid");

      const wallet = await c.query<{ balance: string }>(
        `SELECT balance::text AS balance FROM wallets WHERE user_id = $1`,
        [userId],
      );
      assert.equal(wallet.rows[0].balance, "37.50");

      const ledger = await c.query<{ entry_type: string; amount: string }>(
        `SELECT entry_type, amount::text AS amount FROM wallet_ledger WHERE payment_id = $1`,
        [result.paymentId],
      );
      assert.equal(ledger.rows.length, 1);
      assert.equal(ledger.rows[0].entry_type, "purchase_debit");
      assert.equal(ledger.rows[0].amount, "-12.50");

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
  "wallet rechaza USD y guest",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      await enableWallet(c);
      const userId = await seedUser(c, "100.00");
      const usdOrder = await seedOrder(c, {
        currency: "USD",
        total: "5.00",
        userId,
      });
      // createPayment matriz primero
      await assert.rejects(
        () =>
          createPayment(c, {
            orderId: usdOrder,
            methodCode: "wallet",
            quotedAmount: "5.00",
            quotedCurrency: "USD",
            userId,
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
            correlationId: "corr-usd",
          }),
        (e: unknown) => e instanceof BusinessError,
      );

      const guestOrder = await seedOrder(c, {
        currency: "BOB",
        total: "5.00",
        userId: null,
      });
      await assert.rejects(
        () =>
          createPayment(c, {
            orderId: guestOrder,
            methodCode: "wallet",
            quotedAmount: "5.00",
            quotedCurrency: "BOB",
            userId: null,
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
            correlationId: "corr-guest",
          }),
        (e: unknown) =>
          e instanceof BusinessError && e.code === WALLET_NOT_FOR_GUEST,
      );

      // confirm path: payment wallet sobre pedido USD (si se forzara)
      void FORBIDDEN;
      void WALLET_CURRENCY;
      void INSUFFICIENT_WALLET;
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
      userId = await seedUser(clientSetup, "20.00");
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
        `SELECT balance::text AS balance FROM wallets WHERE user_id = $1`,
        [userId],
      );
      assert.equal(wallet.rows[0].balance, "5.00");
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
      const second = await confirmPayment(c, {
        paymentId: first.paymentId,
        amountReceived: "10.00",
      });
      assert.equal(second.alreadyConfirmed, true);
      const jobs = await c.query(
        `SELECT 1 FROM jobs WHERE dedup_key = $1`,
        [`order.paid:${orderId}`],
      );
      assert.equal(jobs.rowCount, 1);
    });
  },
);
