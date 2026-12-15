import "server-only";
import type { PoolClient } from "pg";
import {
  REFUND_ALREADY_PROCESSED,
  REFUND_NOT_FOUND,
  REFUND_REJECT_REASON_REQUIRED,
  REFUND_STATE_UNSUPPORTED,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { enqueueRefundStateJob } from "./refund-notification";
import { planReject } from "./refund-state";

export type RejectRefundResult = {
  refundId: string;
  status: "rejected";
  amountBob: string;
};

/**
 * AC-R-10/11/13: el admin rechaza una solicitud (`requested|approved`).
 * El motivo (1..300) vive solo en `audit_log`, no en una columna.
 *
 * Lock order FIJO `orders → refunds`. No abre ni cierra TX (dueña el llamador).
 */
export async function rejectRefundRequest(
  db: PoolClient,
  input: {
    refundId: string;
    actorUserId: string;
    reason: string;
    ip: string | null;
    correlationId?: string | null;
  },
): Promise<RejectRefundResult> {
  const pre = await db.query<{ order_id: string }>(
    `SELECT order_id FROM refunds WHERE id = $1`,
    [input.refundId],
  );
  if (!pre.rows[0]) throw new BusinessError(REFUND_NOT_FOUND);

  // Lock #1: orders.
  const orderRes = await db.query<{
    id: string;
    guest_email: string | null;
    user_email: string | null;
    public_code: string;
  }>(
    `SELECT o.id, o.guest_email, o.public_code, u.email AS user_email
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
    status: string;
    amount_bob: string;
  }>(
    `SELECT id, status, amount_bob::text AS amount_bob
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

  const plan = planReject({ status, reason: input.reason });
  if (!plan.ok) {
    if (plan.code === "REFUND_REJECT_REASON_REQUIRED") {
      throw new BusinessError(REFUND_REJECT_REASON_REQUIRED);
    }
    throw new BusinessError(REFUND_ALREADY_PROCESSED);
  }

  const updated = await db.query(
    `UPDATE refunds
     SET status = 'rejected',
         processed_by = $2,
         processed_at = now(),
         updated_at = now()
     WHERE id = $1 AND status IN ('requested', 'approved')`,
    [refund.id, input.actorUserId],
  );
  if ((updated.rowCount ?? 0) === 0) {
    throw new BusinessError(REFUND_ALREADY_PROCESSED);
  }

  const correlationId =
    typeof input.correlationId === "string" ? input.correlationId.trim() || null : null;
  await db.query(
    `INSERT INTO audit_log (
       actor_type, actor_user_id, action, entity_type, entity_id, before, after, ip, correlation_id
     ) VALUES ('user', $1, 'refund.reject', 'refund', $2, $3::jsonb, $4::jsonb, $5, $6)`,
    [
      input.actorUserId,
      refund.id,
      JSON.stringify({ status }),
      JSON.stringify({ status: "rejected", reason: input.reason.trim() }),
      input.ip,
      correlationId,
    ],
  );

  const to = order.user_email ?? order.guest_email;
  if (to) {
    await enqueueRefundStateJob(db, {
      refundId: refund.id,
      status: "rejected",
      to,
      orderCode: order.public_code,
    });
  }

  return {
    refundId: refund.id,
    status: "rejected",
    amountBob: refund.amount_bob,
  };
}
