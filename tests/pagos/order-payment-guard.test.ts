/**
 * Guarda anti doble cobro (spec `pagos-montos`, AC-MON-15).
 *
 * Un pedido con `needs_attention` o con un pago `mismatch` pendiente de revisión
 * no admite un pago nuevo: el proveedor puede haber cobrado ya. Se responde con
 * el código existente `ORDER_NOT_PAYABLE` (sin alta de código público nuevo).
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
import { ORDER_NOT_PAYABLE } from "../../src/lib/errors/codes.ts";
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

type Seeded = { orderId: string; token: string; paymentId: string };

async function seedOrder(
  c: PoolClient,
  input: { needsAttention?: boolean; paymentStatus?: string | null },
): Promise<Seeded> {
  const token = `tok-${randomUUID()}`;
  const order = await c.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, expires_at,
       price_audience, fx_rate_to_bob, needs_attention
     ) VALUES (
       NULL, $1, 'guest', $2, 'pending_payment',
       'USD', '10.00'::numeric, 0, '10.00'::numeric, now() + interval '20 minutes',
       'client', '6.960000', $3
     ) RETURNING id`,
    [
      `guard-${randomUUID().slice(0, 8)}@example.com`,
      hashOpaqueToken(token),
      input.needsAttention ?? false,
    ],
  );
  const orderId = order.rows[0].id;

  const paymentStatus = input.paymentStatus ?? null;
  let paymentId = "";
  if (paymentStatus !== null) {
    const payment = await c.query<{ id: string }>(
      `INSERT INTO payments (
         order_id, method_code, status, currency, amount_expected, amount_bob,
         provider_ref, failure_reason
       ) VALUES (
         $1, 'binance_pay', $2, 'USD', '10.00000000'::numeric, '69.60'::numeric,
         $3, $4
       ) RETURNING id`,
      [
        orderId,
        paymentStatus,
        `prepay-${randomUUID()}`,
        paymentStatus === "mismatch" ? "PAYMENT_AMOUNT_MISMATCH" : null,
      ],
    );
    paymentId = payment.rows[0].id;
  }
  return { orderId, token, paymentId };
}

const gated = !isHappyPathAvailable();

test(
  "AC-MON-15: pago mismatch pendiente → ORDER_NOT_PAYABLE y sin pago nuevo",
  { skip: gated },
  async () => {
    const pool = await testPool();
    const connection = await pool.connect();
    let seeded: Seeded;
    try {
      await connection.query("BEGIN");
      seeded = await seedOrder(connection, { paymentStatus: "mismatch" });
      await connection.query("COMMIT");
    } catch (e) {
      await connection.query("ROLLBACK");
      throw e;
    } finally {
      connection.release();
    }

    await assert.rejects(
      () =>
        startOrderPayment(
          { pool },
          {
            token: seeded.token,
            methodCode: "binance_pay",
            correlationId: `corr-${randomUUID()}`,
          },
        ),
      (err: unknown) =>
        err instanceof BusinessError && err.code === ORDER_NOT_PAYABLE,
    );

    const payments = await pool.query(
      `SELECT 1 FROM payments WHERE order_id = $1`,
      [seeded.orderId],
    );
    assert.equal(payments.rowCount, 1, "no se crea un segundo pago");
  },
);

test(
  "AC-MON-15: pedido con needs_attention → ORDER_NOT_PAYABLE",
  { skip: gated },
  async () => {
    const pool = await testPool();
    const connection = await pool.connect();
    let seeded: Seeded;
    try {
      await connection.query("BEGIN");
      seeded = await seedOrder(connection, {
        needsAttention: true,
        paymentStatus: "pending",
      });
      await connection.query("COMMIT");
    } catch (e) {
      await connection.query("ROLLBACK");
      throw e;
    } finally {
      connection.release();
    }

    await assert.rejects(
      () =>
        startOrderPayment(
          { pool },
          {
            token: seeded.token,
            methodCode: "binance_pay",
            correlationId: `corr-${randomUUID()}`,
          },
        ),
      (err: unknown) =>
        err instanceof BusinessError && err.code === ORDER_NOT_PAYABLE,
    );

    const payments = await pool.query(
      `SELECT 1 FROM payments WHERE order_id = $1`,
      [seeded.orderId],
    );
    assert.equal(payments.rowCount, 1, "no se crea un segundo pago");
  },
);
