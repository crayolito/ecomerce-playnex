import "server-only";
import type { PoolClient } from "pg";
import {
  REFUND_ACTION_NOT_ALLOWED,
  REFUND_ALREADY_PROCESSED,
  REFUND_NOT_FOUND,
  REFUND_STATE_UNSUPPORTED,
  REFUND_REQUEST_INVALID,
  VALIDATION_FAILED,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { resolveRefundAmountUsd } from "./refund-lines";
import { enqueueRefundStateJob } from "./refund-notification";
import { planApprove } from "./refund-state";

export type ApproveRefundResult = {
  refundId: string;
  destination: "wallet" | "original_method";
  status: "approved" | "done";
  amountBob: string;
  amountUsd: string;
  /** true solo cuando se acreditó a la billetera. */
  credited: boolean;
};

/**
 * AC-R-05..07: el ADMIN elige el destino al aprobar.
 * - `wallet` (solo pedido con usuario): `requested → done` + ledger + audit + job.
 * - `original_method` (registrado o invitado): `requested → approved` + audit + job.
 *
 * Lock order FIJO `orders → refunds`. No abre ni cierra TX (dueña el llamador).
 */
export async function approveRefundRequest(
  db: PoolClient,
  input: {
    refundId: string;
    actorUserId: string;
    destination: "wallet" | "original_method";
    externalRef?: string | null;
    ip: string | null;
    correlationId?: string | null;
  },
): Promise<ApproveRefundResult> {
  if (
    input.destination !== "wallet" &&
    input.destination !== "original_method"
  ) {
    throw new BusinessError(VALIDATION_FAILED);
  }
  const schema = await db.query<{ ok: number }>(
    `SELECT 1 AS ok FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'refunds'
       AND column_name = 'approved_at'
     LIMIT 1`,
  );
  if (!schema.rows[0]) throw new BusinessError(REFUND_STATE_UNSUPPORTED);

  const pre = await db.query<{ order_id: string }>(
    `SELECT order_id FROM refunds WHERE id = $1`,
    [input.refundId],
  );
  if (!pre.rows[0]) throw new BusinessError(REFUND_NOT_FOUND);

  // Lock #1: orders.
  const orderRes = await db.query<{
    id: string;
    user_id: string | null;
    guest_email: string | null;
    user_email: string | null;
    public_code: string;
  }>(
    `SELECT o.id, o.user_id, o.guest_email, o.public_code, u.email AS user_email
     FROM orders o
     LEFT JOIN users u ON u.id = o.user_id
     WHERE o.id = $1
     FOR UPDATE OF o`,
    [pre.rows[0].order_id],
  );
  const order = orderRes.rows[0];
  if (!order) throw new BusinessError(REFUND_NOT_FOUND);

  // Lock #2: refunds.
  const refundRes = await db.query<{
    id: string;
    order_id: string;
    payment_id: string;
    status: string;
    amount_bob: string;
  }>(
    `SELECT id, order_id, payment_id, status, amount_bob::text AS amount_bob
     FROM refunds WHERE id = $1 FOR UPDATE`,
    [input.refundId],
  );
  const refund = refundRes.rows[0];
  if (!refund) throw new BusinessError(REFUND_NOT_FOUND);

  const status = refund.status;
  if (
    status !== "requested" &&
    status !== "approved" &&
    status !== "done" &&
    status !== "rejected"
  ) {
    throw new BusinessError(REFUND_STATE_UNSUPPORTED);
  }
  const plan = planApprove({
    status,
    destination: input.destination,
    orderHasUser: order.user_id !== null,
  });
  if (!plan.ok) {
    if (plan.code === "REFUND_ACTION_NOT_ALLOWED") {
      throw new BusinessError(REFUND_ACTION_NOT_ALLOWED);
    }
    throw new BusinessError(REFUND_ALREADY_PROCESSED);
  }

  const to = order.user_email ?? order.guest_email;
  if (!to) throw new BusinessError(REFUND_REQUEST_INVALID);

  const amountUsd = await resolveRefundAmountUsd(db, refund.id);
  if (input.destination === "wallet") {
    if (!order.user_id) throw new BusinessError(REFUND_ACTION_NOT_ALLOWED);
    await db.query(
      `INSERT INTO wallets (user_id, balance_usd) VALUES ($1, 0)
       ON CONFLICT (user_id) DO NOTHING`,
      [order.user_id],
    );
    const updated = await db.query(
      `UPDATE refunds
       SET status = 'done',
           destination = 'wallet',
           amount_usd = $3::numeric,
           approved_by = $2,
           approved_at = now(),
           processed_by = $2,
           processed_at = now(),
           updated_at = now()
       WHERE id = $1 AND status = 'requested'`,
      [refund.id, input.actorUserId, amountUsd],
    );
    if ((updated.rowCount ?? 0) === 0) {
      throw new BusinessError(REFUND_ALREADY_PROCESSED);
    }
    await db.query(
      `INSERT INTO wallet_ledger (
         user_id, entry_type, amount_usd, refund_id, order_id, payment_id, idempotency_key
       ) VALUES ($1, 'refund_credit', $2::numeric, $3, $4, $5, $6)`,
      [
        order.user_id,
        amountUsd,
        refund.id,
        refund.order_id,
        refund.payment_id,
        `refund:${refund.id}`,
      ],
    );
    await insertApproveAudit(db, {
      actorUserId: input.actorUserId,
      refundId: refund.id,
      before: { status: "requested" },
      after: { status: "done", destination: "wallet" },
      ip: input.ip,
      correlationId: input.correlationId ?? null,
    });
    await enqueueRefundStateJob(db, {
      refundId: refund.id,
      status: "done",
      to,
      orderCode: order.public_code,
    });
    return {
      refundId: refund.id,
      destination: "wallet",
      status: "done",
      amountBob: refund.amount_bob,
      amountUsd,
      credited: true,
    };
  }

  const externalRef = input.externalRef?.trim() || null;
  const updated = await db.query(
    `UPDATE refunds
     SET status = 'approved',
         destination = 'original_method',
         approved_by = $2,
         approved_at = now(),
         external_ref = $3,
         amount_usd = $4::numeric,
         updated_at = now()
     WHERE id = $1 AND status = 'requested'`,
    [refund.id, input.actorUserId, externalRef, amountUsd],
  );
  if ((updated.rowCount ?? 0) === 0) {
    throw new BusinessError(REFUND_ALREADY_PROCESSED);
  }
  await insertApproveAudit(db, {
    actorUserId: input.actorUserId,
    refundId: refund.id,
    before: { status: "requested" },
    after: { status: "approved", destination: "original_method" },
    ip: input.ip,
    correlationId: input.correlationId ?? null,
  });
  await enqueueRefundStateJob(db, {
    refundId: refund.id,
    status: "approved",
    to,
    orderCode: order.public_code,
  });
  return {
    refundId: refund.id,
    destination: "original_method",
    status: "approved",
    amountBob: refund.amount_bob,
    amountUsd,
    credited: false,
  };
}

async function insertApproveAudit(
  db: PoolClient,
  input: {
    actorUserId: string;
    refundId: string;
    before: Record<string, string>;
    after: Record<string, string>;
    ip: string | null;
    correlationId?: string | null;
  },
): Promise<void> {
  const correlationId =
    typeof input.correlationId === "string" ? input.correlationId.trim() || null : null;
  await db.query(
    `INSERT INTO audit_log (
       actor_type, actor_user_id, action, entity_type, entity_id, before, after, ip, correlation_id
     ) VALUES ('user', $1, 'refund.approve', 'refund', $2, $3::jsonb, $4::jsonb, $5, $6)`,
    [
      input.actorUserId,
      input.refundId,
      JSON.stringify(input.before),
      JSON.stringify(input.after),
      input.ip,
      correlationId,
    ],
  );
}
