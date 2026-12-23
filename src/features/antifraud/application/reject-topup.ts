import "server-only";
import type { PoolClient } from "pg";
import { BusinessError } from "../../../lib/errors/problem";
import {
  FRAUD_ALREADY_RESOLVED,
  FRAUD_NOT_IN_HOLD,
  FRAUD_REASON_REQUIRED,
  WALLET_TOPUP_NOT_FOUND,
} from "../../../lib/errors/codes";

type LockedTopup = {
  id: string;
  userId: string;
  status: string;
};

export type RejectTopupResult = {
  status: "rejected" | "already_rejected";
  topupId: string;
  userId: string;
  previousStatus: string;
};

/**
 * TX de rechazo de una recarga en revisión: motivo obligatorio 3..500,
 * `wallet_topups` → `rejected` con `failure_reason` y reviewer, sin crédito.
 * Si ya estaba rechazada devuelve idempotencia sin sobrescribir el motivo.
 */
export async function rejectTopup(
  db: PoolClient,
  input: {
    topupId: string;
    adminUserId: string;
    reason: string;
    now?: Date;
  },
): Promise<RejectTopupResult> {
  const reason = input.reason.trim();
  if (reason.length < 3 || reason.length > 500) {
    throw new BusinessError(FRAUD_REASON_REQUIRED);
  }
  const now = input.now ?? new Date();
  const locked = await db.query<LockedTopup>(
    `SELECT id, user_id AS "userId", status
     FROM wallet_topups
     WHERE id = $1
     FOR UPDATE`,
    [input.topupId],
  );
  const topup = locked.rows[0];
  if (!topup) throw new BusinessError(WALLET_TOPUP_NOT_FOUND);

  if (topup.status === "rejected") {
    return {
      status: "already_rejected",
      topupId: topup.id,
      userId: topup.userId,
      previousStatus: topup.status,
    };
  }
  if (
    topup.status === "confirmed" ||
    topup.status === "late_confirmed" ||
    topup.status === "mismatch"
  ) {
    throw new BusinessError(FRAUD_ALREADY_RESOLVED);
  }
  if (topup.status !== "review") {
    throw new BusinessError(FRAUD_NOT_IN_HOLD);
  }

  const updated = await db.query<{ id: string }>(
    `UPDATE wallet_topups
     SET status = 'rejected',
         failure_reason = $2,
         reviewed_by = $3,
         reviewed_at = $4::timestamptz
     WHERE id = $1 AND status = 'review'
     RETURNING id`,
    [topup.id, reason, input.adminUserId, now.toISOString()],
  );
  if (!updated.rows[0]) {
    return {
      status: "already_rejected",
      topupId: topup.id,
      userId: topup.userId,
      previousStatus: topup.status,
    };
  }

  return {
    status: "rejected",
    topupId: topup.id,
    userId: topup.userId,
    previousStatus: topup.status,
  };
}
