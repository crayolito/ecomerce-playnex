import "server-only";
import type { PoolClient } from "pg";
import { BusinessError } from "../../../lib/errors/problem";
import {
  FRAUD_ALREADY_RESOLVED,
  FRAUD_NOT_IN_HOLD,
  WALLET_TOPUP_NOT_FOUND,
} from "../../../lib/errors/codes";

type LockedTopup = {
  id: string;
  userId: string;
  amountBob: string;
  amountUsd: string;
  status: string;
};

export type ApproveTopupResult = {
  status: "approved" | "already_confirmed";
  topupId: string;
  userId: string;
  amountBob: string;
  amountUsd: string;
  previousStatus: string;
};

/**
 * TX atómica de aprobación de una recarga en revisión: lock `FOR UPDATE`,
 * `wallet_topups` → `confirmed` + `confirmed_at` + reviewer, asegura la fila
 * `wallets` e inserta el asiento `topup_credit` (el trigger aplica el saldo).
 * Si ya estaba confirmada no duplica asiento ni crédito.
 */
export async function approveTopup(
  db: PoolClient,
  input: {
    topupId: string;
    adminUserId: string;
    now?: Date;
  },
): Promise<ApproveTopupResult> {
  const now = input.now ?? new Date();
  const locked = await db.query<LockedTopup>(
    `SELECT id, user_id AS "userId", amount_bob::text AS "amountBob",
            base_usdt::text AS "amountUsd", status
     FROM wallet_topups
     WHERE id = $1
     FOR UPDATE`,
    [input.topupId],
  );
  const topup = locked.rows[0];
  if (!topup) throw new BusinessError(WALLET_TOPUP_NOT_FOUND);

  if (topup.status === "confirmed" || topup.status === "late_confirmed") {
    return {
      status: "already_confirmed",
      topupId: topup.id,
      userId: topup.userId,
      amountBob: topup.amountBob,
      amountUsd: topup.amountUsd,
      previousStatus: topup.status,
    };
  }
  if (topup.status === "rejected" || topup.status === "mismatch") {
    throw new BusinessError(FRAUD_ALREADY_RESOLVED);
  }
  if (topup.status !== "review") {
    throw new BusinessError(FRAUD_NOT_IN_HOLD);
  }

  const updated = await db.query<{ id: string }>(
    `UPDATE wallet_topups
     SET status = 'confirmed',
         confirmed_at = $2::timestamptz,
         reviewed_by = $3,
         reviewed_at = $2::timestamptz
     WHERE id = $1 AND status = 'review'
     RETURNING id`,
    [topup.id, now.toISOString(), input.adminUserId],
  );
  if (!updated.rows[0]) {
    return {
      status: "already_confirmed",
      topupId: topup.id,
      userId: topup.userId,
      amountBob: topup.amountBob,
      amountUsd: topup.amountUsd,
      previousStatus: topup.status,
    };
  }

  await db.query(
    `INSERT INTO wallets (user_id, balance_usd) VALUES ($1, 0)
     ON CONFLICT (user_id) DO NOTHING`,
    [topup.userId],
  );
  await db.query(
    `INSERT INTO wallet_ledger (
       user_id, entry_type, amount_usd, topup_id, idempotency_key, note, created_by
     ) VALUES ($1, 'topup_credit', $2::numeric, $3, $4, 'Recarga Binance', $5)`,
    [
      topup.userId,
      topup.amountUsd,
      topup.id,
      `topup:${topup.id}`,
      input.adminUserId,
    ],
  );

  return {
    status: "approved",
    topupId: topup.id,
    userId: topup.userId,
    amountBob: topup.amountBob,
    amountUsd: topup.amountUsd,
    previousStatus: topup.status,
  };
}
