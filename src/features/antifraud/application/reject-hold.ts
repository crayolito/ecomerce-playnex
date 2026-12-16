import "server-only";
import type { PoolClient } from "pg";
import { BusinessError } from "../../../lib/errors/problem";
import {
  FRAUD_NOT_IN_HOLD,
  ORDER_NOT_FOUND,
  FRAUD_REASON_REQUIRED,
} from "../../../lib/errors/codes";
import { createRefund } from "../../payments/lib/refunds";
import { releaseStockForOrder } from "../../checkout/lib/stock";
import { cancelDelayJob } from "../data/jobs";
import { insertAntifraudEvent } from "../data/events";
import {
  findAssessmentDecision,
  findResolutionDecision,
  insertDecision,
  isUniqueViolation,
} from "../data/fraud-decisions";
import { lockOrder } from "../data/order-signals";

export type RejectHoldResult =
  | {
      status: "rejected";
      orderId: string;
      decisionId: string;
      refundId: string;
      refundDestination: "wallet" | "original_method";
      releasedStock: number;
    }
  | { status: "already_resolved"; orderId: string };

/**
 * TX-Reject (AC-A3): retención/demora → rechazado.
 * Misma TX compartida: decisión + cancelación del pedido + stock + refund
 * (`createRefund` acepta el `PoolClient` del llamador). Idempotente por
 * índice de resolución; cancelación condicional a `paid` (carrera vs pagos).
 */
export async function rejectHold(
  db: PoolClient,
  input: {
    orderId: string;
    adminUserId: string;
    paymentId: string | null;
    reason: string;
    now?: Date;
    correlationId?: string | null;
  },
): Promise<RejectHoldResult> {
  const reason = input.reason.trim();
  if (reason.length === 0) throw new BusinessError(FRAUD_REASON_REQUIRED);

  const order = await lockOrder(db, input.orderId);
  if (!order) throw new BusinessError(ORDER_NOT_FOUND);

  if (await findResolutionDecision(db, order.id)) {
    return { status: "already_resolved", orderId: order.id };
  }

  const assessment = await findAssessmentDecision(db, order.id);
  if (!assessment) throw new BusinessError(FRAUD_NOT_IN_HOLD);
  const isHeld =
    (assessment.kind === "assessment" &&
      (assessment.outcome === "retencion" || assessment.outcome === "demora")) ||
    assessment.kind === "assessment_failed";
  if (!isHeld) throw new BusinessError(FRAUD_NOT_IN_HOLD);

  const paymentId = input.paymentId ?? (await latestPaymentId(db, order.id));
  if (!paymentId) throw new BusinessError(ORDER_NOT_FOUND);

  let decisionId: string;
  try {
    decisionId = await insertDecision(db, {
      orderId: order.id,
      paymentId,
      kind: "rejected",
      outcome: null,
      actorUserId: input.adminUserId,
      reason,
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return { status: "already_resolved", orderId: order.id };
    }
    throw err;
  }

  await cancelDelayJob(db, order.id);
  await insertAntifraudEvent(db, {
    kind: "rejected",
    signalCode: "REJECTED",
    actorUserId: input.adminUserId,
    meta: { orderId: order.id },
  });
  await db.query(
    `UPDATE orders SET status = 'cancelled', updated_at = now()
     WHERE id = $1 AND status = 'paid'`,
    [order.id],
  );
  const releasedStock = await releaseStockForOrder({ db, orderId: order.id });
  const refund = await createRefund(db, {
    orderId: order.id,
    paymentId,
    requestedBy: input.adminUserId,
    correlationId: input.correlationId ?? null,
  });

  return {
    status: "rejected",
    orderId: order.id,
    decisionId,
    refundId: refund.refundId,
    refundDestination: refund.destination,
    releasedStock,
  };
}

async function latestPaymentId(db: PoolClient, orderId: string): Promise<string | null> {
  const result = await db.query<{ id: string }>(
    `SELECT id FROM payments
     WHERE order_id = $1 AND status = 'confirmed'
     ORDER BY confirmed_at DESC NULLS LAST, created_at DESC
     LIMIT 1`,
    [orderId],
  );
  return result.rows[0]?.id ?? null;
}
