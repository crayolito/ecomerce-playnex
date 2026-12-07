import "server-only";
import type { PoolClient } from "pg";
import {
  FORBIDDEN,
  INSUFFICIENT_WALLET,
  ORDER_NOT_FOUND,
  ORDER_NOT_PAYABLE,
  WALLET_CURRENCY,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { createPayment } from "./create-payment";

export type ConfirmPaymentResult = {
  paymentId: string;
  orderId: string;
  alreadyConfirmed: boolean;
};

/**
 * Confirma un pago pendiente → orders.paid + job order.paid (misma TX).
 * Wallet: exige BOB + user_id y escribe purchase_debit en la misma TX.
 */
export async function confirmPayment(
  db: PoolClient,
  input: {
    paymentId: string;
    amountReceived: string;
    rawConfirmation?: unknown;
    clock?: { now(): Date };
  },
): Promise<ConfirmPaymentResult> {
  const now = (input.clock?.now() ?? new Date()).toISOString();

  const payRes = await db.query<{
    id: string;
    order_id: string;
    method_code: string;
    status: string;
    currency: string;
    amount_expected: string;
    amount_bob: string;
  }>(
    `SELECT id, order_id, method_code, status, currency,
            amount_expected::text AS amount_expected,
            amount_bob::text AS amount_bob
     FROM payments
     WHERE id = $1
     FOR UPDATE`,
    [input.paymentId],
  );
  const payment = payRes.rows[0];
  if (!payment) throw new BusinessError(ORDER_NOT_FOUND);

  if (payment.status === "confirmed") {
    return {
      paymentId: payment.id,
      orderId: payment.order_id,
      alreadyConfirmed: true,
    };
  }
  if (payment.status !== "pending" && payment.status !== "created") {
    throw new BusinessError(ORDER_NOT_PAYABLE);
  }

  const orderRes = await db.query<{
    id: string;
    status: string;
    currency: string;
    total: string;
    user_id: string | null;
  }>(
    `SELECT id, status, currency, total::text AS total, user_id
     FROM orders
     WHERE id = $1
     FOR UPDATE`,
    [payment.order_id],
  );
  const order = orderRes.rows[0];
  if (!order) throw new BusinessError(ORDER_NOT_FOUND);
  if (order.status !== "pending_payment") {
    throw new BusinessError(ORDER_NOT_PAYABLE);
  }

  if (payment.method_code === "wallet") {
    if (order.currency !== "BOB") throw new BusinessError(WALLET_CURRENCY);
    if (!order.user_id) throw new BusinessError(FORBIDDEN);
    await ensureWallet(db, order.user_id);
    await db.query(`SELECT user_id FROM wallets WHERE user_id = $1 FOR UPDATE`, [
      order.user_id,
    ]);
    try {
      await db.query(
        `INSERT INTO wallet_ledger (
           user_id, entry_type, amount, order_id, payment_id, idempotency_key
         ) VALUES (
           $1, 'purchase_debit', $2::numeric, $3, $4, $5
         )`,
        [
          order.user_id,
          `-${payment.amount_bob}`,
          order.id,
          payment.id,
          `pay:${payment.id}`,
        ],
      );
    } catch (err) {
      const pgCode =
        typeof err === "object" && err !== null && "code" in err
          ? String((err as { code: unknown }).code)
          : "";
      if (pgCode === "23514") throw new BusinessError(INSUFFICIENT_WALLET);
      throw err;
    }
  }

  const updatedPay = await db.query<{ id: string }>(
    `UPDATE payments
     SET status = 'confirmed',
         amount_received = $2::numeric,
         confirmed_at = $3::timestamptz,
         raw_confirmation = $4::jsonb,
         updated_at = $3::timestamptz
     WHERE id = $1 AND status IN ('created', 'pending')
     RETURNING id`,
    [
      payment.id,
      input.amountReceived,
      now,
      JSON.stringify(input.rawConfirmation ?? { source: "confirm" }),
    ],
  );
  if (!updatedPay.rows[0]) throw new BusinessError(ORDER_NOT_PAYABLE);

  const updatedOrder = await db.query<{ id: string }>(
    `UPDATE orders
     SET status = 'paid', updated_at = $2::timestamptz
     WHERE id = $1 AND status = 'pending_payment'
     RETURNING id`,
    [order.id, now],
  );
  if (!updatedOrder.rows[0]) throw new BusinessError(ORDER_NOT_PAYABLE);

  try {
    await db.query(
      `INSERT INTO jobs (queue, type, payload, run_at, dedup_key)
       VALUES (
         'post_payment',
         'order.paid',
         $1::jsonb,
         $2::timestamptz,
         $3
       )`,
      [
        JSON.stringify({
          orderId: order.id,
          paymentId: payment.id,
          paidAt: now,
          currency: order.currency,
          amount: order.total,
        }),
        now,
        `order.paid:${order.id}`,
      ],
    );
  } catch (err) {
    const pgCode =
      typeof err === "object" && err !== null && "code" in err
        ? String((err as { code: unknown }).code)
        : "";
    // dedup: re-confirmación idempotente ya tiene job vivo
    if (pgCode !== "23505") throw err;
  }

  return {
    paymentId: payment.id,
    orderId: order.id,
    alreadyConfirmed: false,
  };
}

async function ensureWallet(db: PoolClient, userId: string): Promise<void> {
  await db.query(
    `INSERT INTO wallets (user_id, balance) VALUES ($1, 0)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId],
  );
}

/** Paga con billetera: crea payment wallet + confirma en la misma TX. */
export async function payWithWallet(
  db: PoolClient,
  input: {
    orderId: string;
    userId: string;
    quotedAmount: string;
    expiresAt: string;
    correlationId: string;
    clock?: { now(): Date };
  },
): Promise<ConfirmPaymentResult> {
  const payment = await createPayment(db, {
    orderId: input.orderId,
    methodCode: "wallet",
    quotedAmount: input.quotedAmount,
    quotedCurrency: "BOB",
    userId: input.userId,
    expiresAt: input.expiresAt,
    correlationId: input.correlationId,
  });
  return confirmPayment(db, {
    paymentId: payment.paymentId,
    amountReceived: payment.amountExpected,
    rawConfirmation: { method: "wallet" },
    clock: input.clock,
  });
}
