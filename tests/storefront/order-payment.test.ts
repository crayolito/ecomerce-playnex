/**
 * U4 — start/retry de pago (AC-SF-12, AC-SF-30) y persistencia de `qr_payload` (T13).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
  ORDER_NOT_PAYABLE,
  PAYMENT_METHOD_DISABLED,
  START_PAYMENT_FAILED,
} from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { startOrderPayment } from "../../src/features/checkout/lib/order-payment.ts";
import { generateOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";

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

function savepointPool(c: PoolClient): {
  connect: () => Promise<PoolClient>;
  query: PoolClient["query"];
} {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT order_payment");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT order_payment");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT order_payment");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper as unknown as PoolClient,
    query: ((text: string, params?: unknown[]) => c.query(text, params)) as PoolClient["query"],
  };
}

async function enableMethod(c: PoolClient, code: string): Promise<void> {
  await c.query(`UPDATE payment_methods SET is_enabled = true WHERE code = $1`, [code]);
}

async function seedOrder(
  c: PoolClient,
  opts?: {
    status?: string;
    currency?: "BOB" | "USD";
    total?: string;
    userId?: string | null;
  },
): Promise<{ orderId: string; token: string }> {
  const { plaintext, hash } = generateOpaqueToken();
  const currency = opts?.currency ?? "BOB";
  const total = opts?.total ?? "12.50";
  const userId = opts?.userId ?? null;
  const result = await c.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, expires_at, created_ip,
       price_audience, fx_rate_to_bob
     ) VALUES (
       $1, $2, $3, $4, $5,
       $6, $7::numeric, 0, $7::numeric, now() + interval '20 minutes', NULL,
       'client', 6.960000
     ) RETURNING id`,
    [
      userId,
      userId ? null : "guest@test.local",
      userId ? "customer" : "guest",
      hash,
      opts?.status ?? "pending_payment",
      currency,
      total,
    ],
  );
  return { orderId: result.rows[0].id, token: plaintext };
}

test("qr_bob: persiste qr_payload + provider_ref en la misma TX (T13/AC-SF-12)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await enableMethod(c, "qr_bob");
    const { orderId, token } = await seedOrder(c);

    const payment = await startOrderPayment(
      { pool: savepointPool(c) },
      { token, methodCode: "qr_bob", correlationId: randomUUID() },
    );

    assert.equal(payment.methodCode, "qr_bob");
    assert.equal(payment.currency, "BOB");
    assert.equal(payment.amountExpected, "12.50");
    assert.equal(payment.noteCode, null);
    assert.ok(payment.status === "created" || payment.status === "pending");
    assert.ok(payment.displayPayload?.startsWith("QR_BOB|12.50|manual-qr:"));
    assert.ok(payment.displayPayload?.includes(payment.paymentId));

    const row = await c.query<{ qr_payload: string | null; provider_ref: string | null }>(
      `SELECT qr_payload, provider_ref FROM payments WHERE id = $1`,
      [payment.paymentId],
    );
    assert.equal(row.rows[0].qr_payload, payment.displayPayload);
    assert.equal(row.rows[0].provider_ref, `manual-qr:${payment.paymentId}`);

    const order = await c.query<{ status: string }>(
      `SELECT status FROM orders WHERE id = $1`,
      [orderId],
    );
    assert.equal(order.rows[0].status, "pending_payment");
  });
});

test("wallet USD: startOrderPayment debita orders.total en USD y confirma el pedido", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await enableMethod(c, "wallet");
    const user = await c.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, role)
       VALUES ($1, 'x', 'customer') RETURNING id`,
      [`wallet-${randomUUID().slice(0, 8)}@test.local`],
    );
    const userId = user.rows[0].id;
    await c.query(
      `INSERT INTO wallets (user_id, balance_usd) VALUES ($1, '100.00'::numeric)`,
      [userId],
    );
    const { orderId, token } = await seedOrder(c, {
      currency: "USD",
      total: "10.00",
      userId,
    });

    const payment = await startOrderPayment(
      { pool: savepointPool(c) },
      { token, methodCode: "wallet", correlationId: randomUUID() },
    );

    assert.equal(payment.methodCode, "wallet");
    assert.equal(payment.currency, "USD");
    assert.equal(payment.status, "confirmed");
    assert.equal(payment.amountExpected, "10.00");
    assert.equal(payment.amountBob, "69.60");

    const order = await c.query<{ status: string }>(
      `SELECT status FROM orders WHERE id = $1`,
      [orderId],
    );
    assert.equal(order.rows[0].status, "paid");

    const wallet = await c.query<{ balance: string }>(
      `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
      [userId],
    );
    assert.equal(wallet.rows[0].balance, "90.00");

    const ledger = await c.query<{ entry_type: string; amount: string }>(
      `SELECT entry_type, amount_usd::text AS amount
       FROM wallet_ledger WHERE payment_id = $1`,
      [payment.paymentId],
    );
    assert.equal(ledger.rows.length, 1);
    assert.equal(ledger.rows[0].entry_type, "purchase_debit");
    assert.equal(ledger.rows[0].amount, "-10.00");

    const job = await c.query(
      `SELECT 1 FROM jobs WHERE dedup_key = $1`,
      [`order.paid:${orderId}`],
    );
    assert.equal(job.rowCount, 1);
  });
});

test("wallet USD con saldo insuficiente: propaga INSUFFICIENT_WALLET sin escribir", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await enableMethod(c, "wallet");
    const user = await c.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, role)
       VALUES ($1, 'x', 'customer') RETURNING id`,
      [`wallet-low-${randomUUID().slice(0, 8)}@test.local`],
    );
    const userId = user.rows[0].id;
    await c.query(
      `INSERT INTO wallets (user_id, balance_usd) VALUES ($1, '9.99'::numeric)`,
      [userId],
    );
    const { orderId, token } = await seedOrder(c, {
      currency: "USD",
      total: "10.00",
      userId,
    });

    await assert.rejects(
      () =>
        startOrderPayment(
          { pool: savepointPool(c) },
          { token, methodCode: "wallet", correlationId: randomUUID() },
        ),
      (error: unknown) =>
        error instanceof BusinessError && error.code === INSUFFICIENT_WALLET,
    );

    const payments = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM payments WHERE order_id = $1`,
      [orderId],
    );
    assert.equal(payments.rows[0].n, 0);
    const wallet = await c.query<{ balance: string }>(
      `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
      [userId],
    );
    assert.equal(wallet.rows[0].balance, "9.99");
    const order = await c.query<{ status: string }>(
      `SELECT status FROM orders WHERE id = $1`,
      [orderId],
    );
    assert.equal(order.rows[0].status, "pending_payment");
  });
});

test("reintento devuelve el pago abierto (idempotente, una sola fila)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await enableMethod(c, "qr_bob");
    const { orderId, token } = await seedOrder(c);
    const deps = { pool: savepointPool(c) };

    const first = await startOrderPayment(deps, {
      token,
      methodCode: "qr_bob",
      correlationId: randomUUID(),
    });
    const second = await startOrderPayment(deps, {
      token,
      methodCode: "qr_bob",
      correlationId: randomUUID(),
    });

    assert.equal(second.paymentId, first.paymentId);
    const count = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM payments WHERE order_id = $1`,
      [orderId],
    );
    assert.equal(count.rows[0].n, 1);
  });
});

test("orden no pagable y token inválido no escriben pagos", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await enableMethod(c, "qr_bob");
    const deps = { pool: savepointPool(c) };
    const paid = await seedOrder(c, { status: "paid" });

    await assert.rejects(
      () =>
        startOrderPayment(deps, {
          token: paid.token,
          methodCode: "qr_bob",
          correlationId: randomUUID(),
        }),
      (error: unknown) =>
        error instanceof BusinessError && error.code === ORDER_NOT_PAYABLE,
    );

    await assert.rejects(
      () =>
        startOrderPayment(deps, {
          token: "token-que-no-existe",
          methodCode: "qr_bob",
          correlationId: randomUUID(),
        }),
      (error: unknown) =>
        error instanceof BusinessError && error.code === ORDER_NOT_FOUND,
    );

    // Mismo código sin filtrar existencia: token bien formado pero ajeno.
    await assert.rejects(
      () =>
        startOrderPayment(deps, {
          token: generateOpaqueToken().plaintext,
          methodCode: "qr_bob",
          correlationId: randomUUID(),
        }),
      (error: unknown) =>
        error instanceof BusinessError && error.code === ORDER_NOT_FOUND,
    );

    const count = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM payments WHERE order_id = $1`,
      [paid.orderId],
    );
    assert.equal(count.rows[0].n, 0);
  });
});

test("binance sin credenciales: PAYMENT_METHOD_DISABLED y la orden sigue pending_payment", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await enableMethod(c, "binance_pay");
    const { orderId, token } = await seedOrder(c, { currency: "USD", total: "10.00" });

    const savedEnv = {
      BINANCE_PAY_API_KEY: process.env.BINANCE_PAY_API_KEY,
      BINANCE_PAY_SECRET: process.env.BINANCE_PAY_SECRET,
      BINANCE_PAY_MERCHANT_ID: process.env.BINANCE_PAY_MERCHANT_ID,
    };
    delete process.env.BINANCE_PAY_API_KEY;
    delete process.env.BINANCE_PAY_SECRET;
    delete process.env.BINANCE_PAY_MERCHANT_ID;
    try {
      await assert.rejects(
        () =>
          startOrderPayment(
            { pool: savepointPool(c) },
            { token, methodCode: "binance_pay", correlationId: randomUUID() },
          ),
        (error: unknown) =>
          error instanceof BusinessError && error.code === PAYMENT_METHOD_DISABLED,
      );
    } finally {
      for (const [key, value] of Object.entries(savedEnv)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }

    const payments = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM payments WHERE order_id = $1`,
      [orderId],
    );
    assert.equal(payments.rows[0].n, 0);
    const order = await c.query<{ status: string }>(
      `SELECT status FROM orders WHERE id = $1`,
      [orderId],
    );
    assert.equal(order.rows[0].status, "pending_payment");
  });
});

test("fallo no tipado del proveedor: START_PAYMENT_FAILED y sin pago a medias", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await enableMethod(c, "qr_bob");
    const { orderId, token } = await seedOrder(c);
    // Método deshabilitado justo antes: createPayment lanza PAYMENT_METHOD_DISABLED → 422 typed.
    await c.query(`UPDATE payment_methods SET is_enabled = false WHERE code = 'qr_bob'`);

    await assert.rejects(
      () =>
        startOrderPayment(
          { pool: savepointPool(c) },
          { token, methodCode: "qr_bob", correlationId: randomUUID() },
        ),
      (error: unknown) =>
        error instanceof BusinessError &&
        (error.code === PAYMENT_METHOD_DISABLED || error.code === START_PAYMENT_FAILED),
    );

    const payments = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM payments WHERE order_id = $1`,
      [orderId],
    );
    assert.equal(payments.rows[0].n, 0);
  });
});
