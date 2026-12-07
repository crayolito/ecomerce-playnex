import "server-only";
import type { PoolClient } from "pg";
import {
  findAssessmentDecision,
  findResolutionDecision,
  insertDecision,
  isUniqueViolation,
} from "../data/fraud-decisions";
import { enqueueFraudJob } from "../data/jobs";
import { insertAntifraudEvent } from "../data/events";
import { lockOrder } from "../data/order-signals";

export type ProcessDelayResult =
  | {
      status: "noop";
      reason: "not_found" | "not_paid" | "not_delayed" | "already_resolved";
    }
  | { status: "released"; orderId: string; decisionId: string };

/**
 * TX-DelayRelease (AC-G3): al vencer la demora libera el pedido.
 * Solo actúa si la última evaluación fue `demora`; si ya hay resolución
 * (approved/rejected/delay_released) o el pedido no está `paid`, no-op.
 * `delay_released` es append-only y el índice de resolución (AC-G4) hace
 * de idempotencia ante dos workers.
 */
export async function processDelayRelease(
  db: PoolClient,
  input: { orderId: string; paymentId: string | null; now?: Date },
): Promise<ProcessDelayResult> {
  const now = input.now ?? new Date();

  const order = await lockOrder(db, input.orderId);
  if (!order) return { status: "noop", reason: "not_found" };
  if (order.status !== "paid") return { status: "noop", reason: "not_paid" };

  if (await findResolutionDecision(db, order.id)) {
    return { status: "noop", reason: "already_resolved" };
  }

  const assessment = await findAssessmentDecision(db, order.id);
  if (!assessment || assessment.kind !== "assessment" || assessment.outcome !== "demora") {
    return { status: "noop", reason: "not_delayed" };
  }

  let decisionId: string;
  try {
    decisionId = await insertDecision(db, {
      orderId: order.id,
      paymentId: input.paymentId,
      kind: "delay_released",
      outcome: null,
      reason: "demora vencida",
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return { status: "noop", reason: "already_resolved" };
    }
    throw err;
  }

  await insertAntifraudEvent(db, {
    kind: "delay_released",
    signalCode: "DELAY_RELEASED",
    meta: { orderId: order.id },
  });
  await enqueueFraudJob(db, {
    type: "order.release",
    orderId: order.id,
    paymentId: input.paymentId,
    runAt: now,
    via: "delay",
    releasedAt: now,
  });

  return { status: "released", orderId: order.id, decisionId };
}
