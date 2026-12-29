/**
 * U1 — create payment: matriz, amount_bob, AC-NO-TOTAL-USD.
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
  AMOUNT_MISMATCH,
  CURRENCY_METHOD_MISMATCH,
  PAYMENT_METHOD_DISABLED,
  WALLET_NOT_FOR_GUEST,
} from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { createPayment } from "../../src/features/payments/lib/create-payment.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";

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

async function enableMethod(c: PoolClient, code: string): Promise<void> {
  await c.query(`UPDATE payment_methods SET is_enabled = true WHERE code = $1`, [
    code,
  ]);
}

async function seedOrder(
  c: PoolClient,
  opts: {
    currency: "BOB" | "USD";
    total: string;
    fx: string;
    userId?: string | null;
  },
): Promise<{ orderId: string }> {
  const resolvedUser = opts.userId ?? null;
  const hash = createHash("sha256").update(randomUUID()).digest();
  const ins = await c.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, expires_at,
       price_audience, fx_rate_to_bob
     ) VALUES (
       $1, $2, $3, $4, 'pending_payment',
       $5, $6::numeric, 0, $6::numeric, now() + interval '20 minutes',
       'client', $7::numeric
     ) RETURNING id`,
    [
      resolvedUser,
      resolvedUser ? null : `guest-${randomUUID().slice(0, 8)}@example.com`,
      resolvedUser ? "customer" : "guest",
      hash,
      opts.currency,
      opts.total,
      opts.fx,
    ],
  );
  return { orderId: ins.rows[0].id };
}

async function seedUser(c: PoolClient): Promise<string> {
  const email = `u-${randomUUID().slice(0, 8)}@example.com`;
  const row = await c.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role, email_verified_at)
     VALUES ($1, 'x', 'customer', now())
     RETURNING id`,
    [email],
  );
  const userId = row.rows[0].id;
  await c.query(
    `INSERT INTO wallets (user_id, balance_usd) VALUES ($1, 0) ON CONFLICT DO NOTHING`,
    [userId],
  );
  return userId;
}

const gated = !isHappyPathAvailable();

test(
  "AC-M1: BOB+qr_bob crea payment con amount_bob = total",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      await enableMethod(c, "qr_bob");
      const { orderId } = await seedOrder(c, {
        currency: "BOB",
        total: "42.50",
        fx: "6.960000",
      });
      const payment = await createPayment(c, {
        orderId,
        methodCode: "qr_bob",
        quotedAmount: "42.50",
        quotedCurrency: "BOB",
        userId: null,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        correlationId: "corr-m1-bob",
      });
      assert.equal(payment.amountExpected, "42.50");
      assert.equal(payment.amountBob, "42.50");
      assert.equal(payment.currency, "BOB");
      assert.equal(payment.methodCode, "qr_bob");
      assert.equal(payment.status, "pending");
    });
  },
);

test(
  "AC-M3: USD+binance_pay amount_bob = half-up(total × fx)",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      await enableMethod(c, "binance_pay");
      const { orderId } = await seedOrder(c, {
        currency: "USD",
        total: "10.00",
        fx: "6.960000",
      });
      const payment = await createPayment(c, {
        orderId,
        methodCode: "binance_pay",
        quotedAmount: "10.00",
        quotedCurrency: "USD",
        userId: null,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        correlationId: "corr-m3-usd",
      });
      assert.equal(payment.amountExpected, "10.00");
      assert.equal(payment.amountBob, "69.60");
      assert.equal(payment.currency, "USD");
    });
  },
);

test(
  "AC-M1/T4: matriz permite wallet en USD (amount_bob con fx congelado) y rechaza wallet guest",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      await enableMethod(c, "wallet");
      const userId = await seedUser(c);
      const usd = await seedOrder(c, {
        currency: "USD",
        total: "5.00",
        fx: "6.960000",
        userId,
      });
      const payment = await createPayment(c, {
        orderId: usd.orderId,
        methodCode: "wallet",
        quotedAmount: "5.00",
        quotedCurrency: "USD",
        userId,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        correlationId: "corr-matrix-usd",
      });
      assert.equal(payment.currency, "USD");
      assert.equal(payment.methodCode, "wallet");
      assert.equal(payment.amountExpected, "5.00");
      assert.equal(payment.amountBob, "34.80");
      assert.equal(payment.status, "pending");

      // La matriz sigue rechazando un método que no pertenece a la moneda.
      const usdMismatch = await seedOrder(c, {
        currency: "USD",
        total: "5.00",
        fx: "6.960000",
        userId,
      });
      await assert.rejects(
        () =>
          createPayment(c, {
            orderId: usdMismatch.orderId,
            methodCode: "qr_bob",
            quotedAmount: "5.00",
            quotedCurrency: "USD",
            userId,
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
            correlationId: "corr-matrix-mismatch",
          }),
        (e: unknown) =>
          e instanceof BusinessError && e.code === CURRENCY_METHOD_MISMATCH,
      );

      const bobGuest = await seedOrder(c, {
        currency: "BOB",
        total: "5.00",
        fx: "6.960000",
      });
      await assert.rejects(
        () =>
          createPayment(c, {
            orderId: bobGuest.orderId,
            methodCode: "wallet",
            quotedAmount: "5.00",
            quotedCurrency: "BOB",
            userId: null,
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
            correlationId: "corr-matrix-guest",
          }),
        (e: unknown) =>
          e instanceof BusinessError && e.code === WALLET_NOT_FOR_GUEST,
      );
    });
  },
);

test(
  "método disabled → PAYMENT_METHOD_DISABLED",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      await c.query(
        `UPDATE payment_methods SET is_enabled = false WHERE code = 'qr_bob'`,
      );
      const { orderId } = await seedOrder(c, {
        currency: "BOB",
        total: "1.00",
        fx: "6.960000",
      });
      await assert.rejects(
        () =>
          createPayment(c, {
            orderId,
            methodCode: "qr_bob",
            quotedAmount: "1.00",
            quotedCurrency: "BOB",
            userId: null,
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
            correlationId: "corr-disabled",
          }),
        (e: unknown) =>
          e instanceof BusinessError && e.code === PAYMENT_METHOD_DISABLED,
      );
    });
  },
);

test(
  "quotedAmount manipulado → AMOUNT_MISMATCH",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      await enableMethod(c, "qr_bob");
      const { orderId } = await seedOrder(c, {
        currency: "BOB",
        total: "10.00",
        fx: "6.960000",
      });
      await assert.rejects(
        () =>
          createPayment(c, {
            orderId,
            methodCode: "qr_bob",
            quotedAmount: "1.00",
            quotedCurrency: "BOB",
            userId: null,
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
            correlationId: "corr-amount",
          }),
        (e: unknown) =>
          e instanceof BusinessError && e.code === AMOUNT_MISMATCH,
      );
    });
  },
);

test("AC-NO-TOTAL-USD: create-payment y money no referencian total_usd", () => {
  const root = join(process.cwd());
  const files = [
    "src/features/payments/lib/create-payment.ts",
    "src/features/payments/lib/money.ts",
    "src/features/payments/lib/start-payment.ts",
  ];
  for (const rel of files) {
    const text = readFileSync(join(root, rel), "utf8");
    assert.equal(
      /total_usd/i.test(text),
      false,
      `${rel} no debe mencionar total_usd`,
    );
  }
});
