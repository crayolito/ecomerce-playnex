import "server-only";
import type { PoolClient } from "pg";
import {
  FORBIDDEN,
  INSUFFICIENT_WALLET,
  INTERNAL_ERROR,
  ORDER_NOT_FOUND,
  ORDER_NOT_PAYABLE,
  WALLET_CURRENCY,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { createPayment } from "./create-payment";
import {
  classifyOrderForConfirmation,
  type LateConfirmationReason,
  type LateConfirmationSource,
} from "./late-payment-policy";
import { amountUsdFromOrder, compareDecimals } from "./money";

function isWalletOrderCurrency(value: string): value is "BOB" | "USD" {
  return value === "BOB" || value === "USD";
}

export type { LateConfirmationReason, LateConfirmationSource };

export type ConfirmPaymentResult = {
  paymentId: string;
  orderId: string;
  outcome: "confirmed" | "late_confirmed";
  /** true si el pago ya estaba en estado terminal (confirmed o late_confirmed). */
  alreadyConfirmed: boolean;
  /** id del caso en payment_late_confirmations; null si outcome === "confirmed". */
  lateConfirmationId: string | null;
};

type ConfirmPaymentInput = {
  paymentId: string;
  amountReceived: string;
  rawConfirmation?: unknown;
  clock?: { now(): Date };
  source?: LateConfirmationSource;
  correlationId?: string;
  actorType?: "system" | "webhook" | "user";
  actorUserId?: string | null;
  ip?: string | null;
};

function auditActorTypeFor(source: LateConfirmationSource): "system" | "webhook" | "user" {
  if (source === "webhook") return "webhook";
  if (source === "admin_manual") return "user";
  return "system";
}

async function findLateConfirmationId(
  db: PoolClient,
  paymentId: string,
): Promise<string> {
  const row = await db.query<{ id: string }>(
    `SELECT id::text AS id FROM payment_late_confirmations WHERE payment_id = $1`,
    [paymentId],
  );
  if (!row.rows[0]) throw new BusinessError(INTERNAL_ERROR);
  return row.rows[0].id;
}

/**
 * Confirma un pago pendiente bajo el lock canónico `orders → payments`.
 *
 * Pedido pagable: `confirmed` + `orders.paid` + job `order.paid` (misma TX).
 * Pedido no pagable (vencido efectivo o estado no pagable): `late_confirmed` +
 * caso open + `orders.needs_attention` + audit correlacionado, SIN efectos de
 * pedido pagado (D1/D2).
 */
export async function confirmPayment(
  db: PoolClient,
  input: ConfirmPaymentInput,
): Promise<ConfirmPaymentResult> {
  const source: LateConfirmationSource = input.source ?? "internal";
  const nowDate = input.clock?.now() ?? new Date();
  const now = nowDate.toISOString();

  // Referencia sin lock para conocer el pedido dueño del pago; el lock real
  // respeta el orden global orders → payments.
  const ref = await db.query<{ order_id: string }>(
    `SELECT order_id FROM payments WHERE id = $1`,
    [input.paymentId],
  );
  if (!ref.rows[0]) throw new BusinessError(ORDER_NOT_FOUND);

  const orderRes = await db.query<{
    id: string;
    status: string;
    currency: string;
    total: string;
    fx_rate_to_bob: string;
    user_id: string | null;
    expires_at: Date | null;
  }>(
    `SELECT id, status, currency, total::text AS total,
            fx_rate_to_bob::text AS fx_rate_to_bob, user_id, expires_at
     FROM orders
     WHERE id = $1
     FOR UPDATE`,
    [ref.rows[0].order_id],
  );
  const order = orderRes.rows[0];
  if (!order) throw new BusinessError(ORDER_NOT_FOUND);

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
      outcome: "confirmed",
      alreadyConfirmed: true,
      lateConfirmationId: null,
    };
  }
  if (payment.status === "late_confirmed") {
    return {
      paymentId: payment.id,
      orderId: payment.order_id,
      outcome: "late_confirmed",
      alreadyConfirmed: true,
      lateConfirmationId: await findLateConfirmationId(db, payment.id),
    };
  }
  if (payment.status !== "pending" && payment.status !== "created") {
    throw new BusinessError(ORDER_NOT_PAYABLE);
  }

  const classification = classifyOrderForConfirmation({
    status: order.status,
    expiresAt: order.expires_at,
    now: nowDate,
  });

  if (!classification.payable) {
    return recordLateConfirmation(db, {
      payment,
      order,
      reason: classification.reason,
      source,
      input,
      now,
    });
  }

  if (payment.method_code === "wallet") {
    if (!isWalletOrderCurrency(order.currency)) {
      throw new BusinessError(WALLET_CURRENCY);
    }
    if (!order.user_id) throw new BusinessError(FORBIDDEN);
    await ensureWallet(db, order.user_id);
    const walletRes = await db.query<{ balance_usd: string }>(
      `SELECT balance_usd::text AS balance_usd
       FROM wallets
       WHERE user_id = $1
       FOR UPDATE`,
      [order.user_id],
    );
    const balance = walletRes.rows[0]?.balance_usd;
    if (balance === undefined) throw new BusinessError(INTERNAL_ERROR);
    const amountUsd = amountUsdFromOrder({
      currency: order.currency,
      total: order.total,
      fxRateToBob: order.fx_rate_to_bob,
    });
    if (compareDecimals(balance, amountUsd) < 0) {
      throw new BusinessError(INSUFFICIENT_WALLET);
    }
    try {
      await db.query(
        `INSERT INTO wallet_ledger (
           user_id, entry_type, amount_usd, order_id, payment_id, idempotency_key
         ) VALUES (
           $1, 'purchase_debit', $2::numeric, $3, $4, $5
         )`,
        [
          order.user_id,
          `-${amountUsd}`,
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
     SET status = 'paid', paid_at = $2::timestamptz, updated_at = $2::timestamptz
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
    outcome: "confirmed",
    alreadyConfirmed: false,
    lateConfirmationId: null,
  };
}

async function recordLateConfirmation(
  db: PoolClient,
  ctx: {
    payment: {
      id: string;
      order_id: string;
      status: string;
      amount_bob: string;
    };
    order: { id: string; status: string };
    reason: LateConfirmationReason;
    source: LateConfirmationSource;
    input: ConfirmPaymentInput;
    now: string;
  },
): Promise<ConfirmPaymentResult> {
  const { payment, order, reason, source, input, now } = ctx;

  const updatedPay = await db.query<{ id: string }>(
    `UPDATE payments
     SET status = 'late_confirmed',
         amount_received = $2::numeric,
         confirmed_at = $3::timestamptz,
         raw_confirmation = $4::jsonb,
         failure_reason = NULL,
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

  const correlationId = input.correlationId?.trim() || `payment:${payment.id}`;

  const inserted = await db.query<{ id: string }>(
    `INSERT INTO payment_late_confirmations (
       payment_id, order_id, reason, source, correlation_id
     ) VALUES ($1, $2, $3, $4, $5)
     RETURNING id::text AS id`,
    [payment.id, order.id, reason, source, correlationId],
  );
  const lateConfirmationId = inserted.rows[0]?.id;
  if (!lateConfirmationId) throw new BusinessError(INTERNAL_ERROR);

  await db.query(
    `UPDATE orders
     SET needs_attention = true, updated_at = $2::timestamptz
     WHERE id = $1`,
    [order.id, now],
  );

  const actorType = auditActorTypeFor(source);
  const actorUserId = source === "admin_manual" ? input.actorUserId ?? null : null;
  const ip = source === "admin_manual" ? input.ip ?? null : null;

  await db.query(
    `INSERT INTO audit_log (
       actor_type, actor_user_id, action, entity_type, entity_id,
       before, after, ip, correlation_id
     ) VALUES (
       $1, $2, 'payments.late_confirmation.recorded', 'payment', $3,
       $4::jsonb, $5::jsonb, $6, $7
     )`,
    [
      actorType,
      actorUserId,
      payment.id,
      JSON.stringify({ paymentStatus: payment.status, orderStatus: order.status }),
      JSON.stringify({
        lateConfirmationId,
        orderId: order.id,
        paymentStatus: "late_confirmed",
        reason,
        source,
      }),
      ip,
      correlationId,
    ],
  );

  return {
    paymentId: payment.id,
    orderId: order.id,
    outcome: "late_confirmed",
    alreadyConfirmed: false,
    lateConfirmationId,
  };
}

async function ensureWallet(db: PoolClient, userId: string): Promise<void> {
  await db.query(
    `INSERT INTO wallets (user_id, balance_usd) VALUES ($1, 0)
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
  const orderRes = await db.query<{ currency: string }>(
    `SELECT currency FROM orders WHERE id = $1`,
    [input.orderId],
  );
  const order = orderRes.rows[0];
  if (!order) throw new BusinessError(ORDER_NOT_FOUND);
  if (!isWalletOrderCurrency(order.currency)) {
    throw new BusinessError(WALLET_CURRENCY);
  }

  // Savepoint: si el pago se crea pero falla la confirmación (p. ej. saldo
  // insuficiente), el caller conserva su TX y no quedan filas a medias.
  await db.query("SAVEPOINT wallet_pay");
  try {
    const payment = await createPayment(db, {
      orderId: input.orderId,
      methodCode: "wallet",
      quotedAmount: input.quotedAmount,
      quotedCurrency: order.currency,
      userId: input.userId,
      expiresAt: input.expiresAt,
      correlationId: input.correlationId,
    });
    const result = await confirmPayment(db, {
      paymentId: payment.paymentId,
      amountReceived: payment.amountExpected,
      rawConfirmation: { method: "wallet" },
      clock: input.clock,
      source: "wallet",
      correlationId: input.correlationId,
    });
    await db.query("RELEASE SAVEPOINT wallet_pay");
    return result;
  } catch (err) {
    await db.query("ROLLBACK TO SAVEPOINT wallet_pay");
    await db.query("RELEASE SAVEPOINT wallet_pay");
    throw err;
  }
}
