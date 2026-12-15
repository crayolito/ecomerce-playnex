/**
 * AC-R2-3 — startOrderPayment con pedido pending_payment vencido lanza
 * ORDER_NOT_PAYABLE antes de devolver un pago abierto o crear filas.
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
} from "../../scripts/pg-test-harness.mjs";
import { ORDER_NOT_FOUND, ORDER_NOT_PAYABLE } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { hashOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";
import { startOrderPayment } from "../../src/features/checkout/lib/order-payment.ts";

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

async function seedOrder(
  c: PoolClient,
  opts: { expiresAt: "past" | "future"; paymentStatus?: string | null },
): Promise<{ orderId: string; token: string; paymentCount: number }> {
  const token = `tok-${randomUUID()}`;
  const expiresSql = opts.expiresAt === "past" ? "now() - interval '1 minute'" : "now() + interval '20 minutes'";
  const order = await c.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, expires_at,
       price_audience, fx_rate_to_bob
     ) VALUES (
       NULL, $1, 'guest', $2, 'pending_payment',
       'BOB', 12.50, 0, 12.50, ${expiresSql},
       'client', 6.960000
     ) RETURNING id`,
    [`exp-${randomUUID().slice(0, 8)}@example.com`, hashOpaqueToken(token)],
  );
  const orderId = order.rows[0].id;
  let paymentCount = 0;
  if (opts.paymentStatus) {
    await c.query(
      `INSERT INTO payments (
         order_id, method_code, status, currency, amount_expected, amount_bob,
         provider_ref, qr_payload
       ) VALUES ($1, 'qr_bob', $2, 'BOB', 12.50, 12.50, $3, $4)`,
      [
        orderId,
        opts.paymentStatus,
        `manual-qr:${randomUUID()}`,
        `QR_BOB|12.50|manual-qr:${randomUUID()}`,
      ],
    );
    paymentCount = 1;
  }
  return { orderId, token, paymentCount };
}

async function cleanOrder(pool: Pool, orderId: string): Promise<void> {
  await pool.query("DELETE FROM payments WHERE order_id = $1", [orderId]);
  await pool.query("DELETE FROM orders WHERE id = $1", [orderId]);
}

const gated = !isHappyPathAvailable();

test(
  "pedido pending_payment con expires_at vencido lanza ORDER_NOT_PAYABLE y no devuelve pago abierto",
  { skip: gated },
  async () => {
    const pool = await testPool();
    const c = await pool.connect();
    let seeded: Awaited<ReturnType<typeof seedOrder>>;
    try {
      await c.query("BEGIN");
      seeded = await seedOrder(c, { expiresAt: "past", paymentStatus: "pending" });
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    try {
      await assert.rejects(
        () =>
          startOrderPayment(
            { pool },
            { token: seeded.token, methodCode: "qr_bob", correlationId: randomUUID() },
          ),
        (err: unknown) => err instanceof BusinessError && err.code === ORDER_NOT_PAYABLE,
      );
    } finally {
      await cleanOrder(pool, seeded.orderId);
    }
  },
);

test(
  "no inserta pago ni modifica orden vencida",
  { skip: gated },
  async () => {
    const pool = await testPool();
    const c = await pool.connect();
    let seeded: Awaited<ReturnType<typeof seedOrder>>;
    try {
      await c.query("BEGIN");
      seeded = await seedOrder(c, { expiresAt: "past", paymentStatus: null });
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    try {
      await assert.rejects(
        () =>
          startOrderPayment(
            { pool },
            { token: seeded.token, methodCode: "qr_bob", correlationId: randomUUID() },
          ),
        (err: unknown) => err instanceof BusinessError && err.code === ORDER_NOT_PAYABLE,
      );
      const payments = await pool.query(
        `SELECT count(*)::int AS n FROM payments WHERE order_id = $1`,
        [seeded.orderId],
      );
      assert.equal(payments.rows[0].n, 0, "no se inserta pago");
      const order = await pool.query<{ status: string }>(
        `SELECT status FROM orders WHERE id = $1`,
        [seeded.orderId],
      );
      assert.equal(order.rows[0].status, "pending_payment", "la orden no se modifica");
    } finally {
      await cleanOrder(pool, seeded.orderId);
    }
  },
);

test(
  "pedido vigente sigue devolviendo pago abierto",
  { skip: gated },
  async () => {
    const pool = await testPool();
    const c = await pool.connect();
    let seeded: Awaited<ReturnType<typeof seedOrder>>;
    try {
      await c.query("BEGIN");
      seeded = await seedOrder(c, { expiresAt: "future", paymentStatus: "pending" });
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    try {
      const payment = await startOrderPayment(
        { pool },
        { token: seeded.token, methodCode: "qr_bob", correlationId: randomUUID() },
      );
      assert.equal(payment.status, "pending");
      const payments = await pool.query(
        `SELECT count(*)::int AS n FROM payments WHERE order_id = $1`,
        [seeded.orderId],
      );
      assert.equal(payments.rows[0].n, 1);
    } finally {
      await cleanOrder(pool, seeded.orderId);
    }
  },
);

test(
  "token inválido sigue siendo 404 antes del chequeo de vencimiento",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await assert.rejects(
      () =>
        startOrderPayment(
          { pool },
          { token: "no-existe", methodCode: "qr_bob", correlationId: randomUUID() },
        ),
      (err: unknown) => err instanceof BusinessError && err.code === ORDER_NOT_FOUND,
    );
  },
);
