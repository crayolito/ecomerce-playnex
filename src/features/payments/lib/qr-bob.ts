import "server-only";
import type { PoolClient } from "pg";
import { FORBIDDEN, ORDER_NOT_FOUND } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { confirmPayment } from "./confirm-payment";

export type QrBobStatus = "pending" | "paid" | "expired" | "unknown";

export type QrBobPort = {
  createPaymentIntent(input: {
    paymentId: string;
    amountBob: string;
  }): Promise<{ displayPayload: string; providerRef: string }>;
  queryStatus(providerRef: string): Promise<QrBobStatus>;
};

/** v1 manual: no consulta proveedor; admin confirma. */
export class ManualQrBobAdapter implements QrBobPort {
  async createPaymentIntent(input: {
    paymentId: string;
    amountBob: string;
  }): Promise<{ displayPayload: string; providerRef: string }> {
    const providerRef = `manual-qr:${input.paymentId}`;
    return {
      displayPayload: `QR_BOB|${input.amountBob}|${providerRef}`,
      providerRef,
    };
  }

  async queryStatus(providerRef: string): Promise<QrBobStatus> {
    void providerRef;
    return "pending";
  }
}

/**
 * Admin confirma QR BOB: audit_log + confirm idempotente por payment_id.
 */
export async function adminConfirmQrBobPayment(
  db: PoolClient,
  input: {
    paymentId: string;
    adminUserId: string;
    ip: string | null;
    correlationId?: string | null;
  },
): Promise<{ paymentId: string; orderId: string; alreadyConfirmed: boolean }> {
  const pay = await db.query<{
    id: string;
    method_code: string;
    amount_expected: string;
    status: string;
  }>(
    `SELECT id, method_code, amount_expected::text AS amount_expected, status
     FROM payments WHERE id = $1 FOR UPDATE`,
    [input.paymentId],
  );
  const row = pay.rows[0];
  if (!row) throw new BusinessError(ORDER_NOT_FOUND);
  if (row.method_code !== "qr_bob") throw new BusinessError(FORBIDDEN);

  const result = await confirmPayment(db, {
    paymentId: row.id,
    amountReceived: row.amount_expected,
    rawConfirmation: {
      method: "qr_bob",
      confirmedBy: input.adminUserId,
      mode: "manual_v1",
    },
  });

  const correlationId =
    typeof input.correlationId === "string" ? input.correlationId.trim() || null : null;
  await db.query(
    `INSERT INTO audit_log (actor_type, actor_user_id, action, entity_type, entity_id, before, after, ip, correlation_id)
     VALUES ('user', $1, 'payments.qr_bob.confirm', 'payment', $2, $3::jsonb, $4::jsonb, $5, $6)`,
    [
      input.adminUserId,
      row.id,
      JSON.stringify({ status: row.status }),
      JSON.stringify({
        status: "confirmed",
        alreadyConfirmed: result.alreadyConfirmed,
      }),
      input.ip,
      correlationId,
    ],
  );

  return result;
}
