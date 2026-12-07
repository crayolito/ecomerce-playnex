import "server-only";
import type { PoolClient } from "pg";
import {
  FORBIDDEN,
  ORDER_NOT_FOUND,
  REFUND_ALREADY_DONE,
  VALIDATION_FAILED,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { amountBobFromOrder } from "./money";
import { resolveRefundDestination } from "./refund-policy";

export type CreateRefundResult = {
  refundId: string;
  destination: "wallet" | "original_method";
  amountBob: string;
  status: "requested" | "done";
};

/**
 * Reembolso: user_id → siempre wallet BOB (USD usa fx congelado).
 * Guest → original_method requested, sin ledger.
 */
export async function createRefund(
  db: PoolClient,
  input: {
    orderId: string;
    paymentId: string;
    requestedBy: string | null;
  },
): Promise<CreateRefundResult> {
  const orderRes = await db.query<{
    id: string;
    user_id: string | null;
    currency: "BOB" | "USD";
    total: string;
    fx_rate_to_bob: string;
    status: string;
  }>(
    `SELECT id, user_id, currency, total::text AS total,
            fx_rate_to_bob::text AS fx_rate_to_bob, status
     FROM orders WHERE id = $1 FOR UPDATE`,
    [input.orderId],
  );
  const order = orderRes.rows[0];
  if (!order) throw new BusinessError(ORDER_NOT_FOUND);
  if (order.status !== "paid" && order.status !== "cancelled") {
    throw new BusinessError(VALIDATION_FAILED);
  }

  const amountBob = amountBobFromOrder({
    currency: order.currency,
    total: order.total,
    fxRateToBob: order.fx_rate_to_bob,
  });

  const destination = resolveRefundDestination(order.user_id);
  if (destination === "wallet") {
    if (!order.user_id) throw new BusinessError(VALIDATION_FAILED);
    await db.query(
      `INSERT INTO wallets (user_id, balance) VALUES ($1, 0)
       ON CONFLICT (user_id) DO NOTHING`,
      [order.user_id],
    );
    const processedBy = input.requestedBy;
    if (!processedBy) throw new BusinessError(VALIDATION_FAILED);
    const refundIns = await db.query<{ id: string }>(
      `INSERT INTO refunds (
         order_id, payment_id, amount_bob, destination, status,
         requested_by, processed_by, processed_at
       ) VALUES (
         $1, $2, $3::numeric, 'wallet', 'done',
         $4, $4, now()
       )
       RETURNING id`,
      [order.id, input.paymentId, amountBob, processedBy],
    );
    const refundId = refundIns.rows[0].id;
    await db.query(
      `INSERT INTO wallet_ledger (
         user_id, entry_type, amount, refund_id, order_id, payment_id, idempotency_key
       ) VALUES (
         $1, 'refund_credit', $2::numeric, $3, $4, $5, $6
       )`,
      [
        order.user_id,
        amountBob,
        refundId,
        order.id,
        input.paymentId,
        `refund:${refundId}`,
      ],
    );
    return {
      refundId,
      destination: "wallet",
      amountBob,
      status: "done",
    };
  }

  const refundIns = await db.query<{ id: string }>(
    `INSERT INTO refunds (
       order_id, payment_id, amount_bob, destination, status, requested_by
     ) VALUES ($1, $2, $3::numeric, 'original_method', 'requested', $4)
     RETURNING id`,
    [order.id, input.paymentId, amountBob, input.requestedBy],
  );
  return {
    refundId: refundIns.rows[0].id,
    destination: "original_method",
    amountBob,
    status: "requested",
  };
}

/** Admin marca refund guest done (idempotente). */
export async function adminMarkRefundDone(
  db: PoolClient,
  input: {
    refundId: string;
    adminUserId: string;
    externalRef: string;
    ip: string | null;
  },
): Promise<{ refundId: string; alreadyDone: boolean }> {
  if (!input.externalRef.trim()) throw new BusinessError(VALIDATION_FAILED);

  const existing = await db.query<{
    id: string;
    status: string;
    destination: string;
  }>(
    `SELECT id, status, destination FROM refunds WHERE id = $1 FOR UPDATE`,
    [input.refundId],
  );
  const row = existing.rows[0];
  if (!row) throw new BusinessError(ORDER_NOT_FOUND);
  if (row.destination !== "original_method") throw new BusinessError(FORBIDDEN);
  if (row.status === "done") {
    return { refundId: row.id, alreadyDone: true };
  }
  if (row.status !== "requested") throw new BusinessError(REFUND_ALREADY_DONE);

  await db.query(
    `UPDATE refunds
     SET status = 'done',
         processed_by = $2,
         processed_at = now(),
         external_ref = $3,
         updated_at = now()
     WHERE id = $1 AND status = 'requested'`,
    [row.id, input.adminUserId, input.externalRef.trim()],
  );

  await db.query(
    `INSERT INTO audit_log (actor_type, actor_user_id, action, entity_type, entity_id, before, after, ip)
     VALUES ('user', $1, 'payments.refund.mark_done', 'refund', $2, $3::jsonb, $4::jsonb, $5)`,
    [
      input.adminUserId,
      row.id,
      JSON.stringify({ status: "requested" }),
      JSON.stringify({ status: "done", externalRef: input.externalRef.trim() }),
      input.ip,
    ],
  );

  return { refundId: row.id, alreadyDone: false };
}
