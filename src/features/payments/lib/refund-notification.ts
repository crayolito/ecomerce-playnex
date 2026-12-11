import "server-only";
import type { PoolClient } from "pg";

/**
 * AC-R-10b: outbox de correo de estado del reembolso. El `INSERT` en `jobs`
 * va en la MISMA TX del cambio de estado (la idempotencia la da `uq_jobs_dedup`);
 * el envío real lo hace el worker que consume `jobs`, nunca el caso de uso.
 */
export type RefundNotificationStatus =
  | "requested"
  | "approved"
  | "done"
  | "rejected";

const QUEUE = "email";
const TYPE = "pagos.refund_state";
const TEMPLATE = "pagos.refund_state";

export function refundStateDedupKey(
  refundId: string,
  status: RefundNotificationStatus,
): string {
  return `refund:${refundId}:${status}`;
}

export async function enqueueRefundStateJob(
  db: PoolClient,
  input: {
    refundId: string;
    status: RefundNotificationStatus;
    /** users.email (registrado) u orders.guest_email (invitado). */
    to: string;
    /** orders.public_code: sin esto el correo no dice de qué pedido habla. */
    orderCode?: string | null;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO jobs (queue, type, payload, run_at, dedup_key)
     VALUES ($1, $2, $3::jsonb, now(), $4)
     ON CONFLICT DO NOTHING`,
    [
      QUEUE,
      TYPE,
      JSON.stringify({
        template: TEMPLATE,
        to: input.to,
        refundId: input.refundId,
        status: input.status,
        ...(input.orderCode ? { orderCode: input.orderCode } : {}),
      }),
      refundStateDedupKey(input.refundId, input.status),
    ],
  );
}
