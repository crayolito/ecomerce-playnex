import "server-only";
import type { PoolClient } from "pg";
import { BusinessError } from "../../../lib/errors/problem";
import { FRAUD_NOT_IN_HOLD, ORDER_NOT_FOUND } from "../../../lib/errors/codes";
import { cancelDelayJob, enqueueFraudJob, hasReleaseJob } from "../data/jobs";
import { insertAntifraudEvent } from "../data/events";
import {
  findAssessmentDecision,
  findResolutionDecision,
  insertDecision,
  isUniqueViolation,
} from "../data/fraud-decisions";
import { lockOrder } from "../data/order-signals";

export type ApproveHoldResult =
  | { status: "approved"; orderId: string; decisionId: string }
  | { status: "already_resolved"; orderId: string };

/**
 * TX-Approve (AC-A2): retención/demora → liberado por un admin.
 * `FOR UPDATE` del pedido + índice de resolución (AC-G4) = idempotente.
 * Cancela el `fraud.delay` vivo y encola `order.release` (via approve).
 */
export async function approveHold(
  db: PoolClient,
  input: {
    orderId: string;
    adminUserId: string;
    paymentId?: string | null;
    now?: Date;
  },
): Promise<ApproveHoldResult> {
  const now = input.now ?? new Date();
  const order = await lockOrder(db, input.orderId);
  if (!order) throw new BusinessError(ORDER_NOT_FOUND);

  const resolution = await findResolutionDecision(db, order.id);
  if (resolution) {
    return { status: "already_resolved", orderId: order.id };
  }

  const assessment = await findAssessmentDecision(db, order.id);
  if (!assessment) throw new BusinessError(FRAUD_NOT_IN_HOLD);
  const isHeld =
    (assessment.kind === "assessment" &&
      (assessment.outcome === "retencion" || assessment.outcome === "demora")) ||
    assessment.kind === "assessment_failed";
  if (!isHeld) throw new BusinessError(FRAUD_NOT_IN_HOLD);

  let decisionId: string;
  try {
    decisionId = await insertDecision(db, {
      orderId: order.id,
      paymentId: input.paymentId ?? null,
      kind: "approved",
      outcome: null,
      actorUserId: input.adminUserId,
      reason: "aprobado por admin",
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return { status: "already_resolved", orderId: order.id };
    }
    throw err;
  }

  await cancelDelayJob(db, order.id);
  await insertAntifraudEvent(db, {
    kind: "approved",
    signalCode: "APPROVED",
    actorUserId: input.adminUserId,
    meta: { orderId: order.id },
  });
  // Si el release ya existe (no debería con retención), no se duplica.
  if (!(await hasReleaseJob(db, order.id))) {
    await enqueueFraudJob(db, {
      type: "order.release",
      orderId: order.id,
      paymentId: input.paymentId ?? null,
      runAt: now,
      via: "approve",
      releasedAt: now,
    });
  }

  return { status: "approved", orderId: order.id, decisionId };
}
