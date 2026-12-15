import "server-only";
import type { Pool } from "pg";

/**
 * Cola "Pagos tardíos" (AC-LP-12): solo casos `open`, FIFO por `(created_at, id)`.
 * Allowlist de columnas: nunca salen `raw_confirmation`, `qr_payload`,
 * `checkout_url`, email/nombre del cliente, IP ni datos de entrega.
 */

type DB = Pick<Pool, "query">;

export type LatePaymentQueueRow = {
  id: string;
  paymentId: string;
  orderId: string;
  publicCode: string;
  methodCode: string;
  amountExpected: string;
  amountReceived: string;
  currency: string;
  orderStatus: string;
  orderExpiresAt: string | null;
  reason: string;
  source: string;
  correlationId: string;
  createdAt: string;
};

export type LatePaymentCursor = { createdAt: string; id: string };

/** Única definición del filtro: listado y total no pueden divergir. */
const LATE_OPEN_WHERE = `lc.status = 'open'`;

const LATE_OPEN_SELECT = `SELECT lc.id::text AS id,
       lc.payment_id::text AS "paymentId",
       lc.order_id::text AS "orderId",
       o.public_code AS "publicCode",
       p.method_code AS "methodCode",
       p.amount_expected::text AS "amountExpected",
       p.amount_received::text AS "amountReceived",
       p.currency,
       o.status AS "orderStatus",
       o.expires_at::text AS "orderExpiresAt",
       lc.reason,
       lc.source,
       lc.correlation_id AS "correlationId",
       lc.created_at::text AS "createdAt"
  FROM payment_late_confirmations lc
  JOIN payments p ON p.id = lc.payment_id
  JOIN orders o ON o.id = lc.order_id
 WHERE ${LATE_OPEN_WHERE}`;

export async function readLatePayments(
  db: DB,
  input: { cursor?: LatePaymentCursor; limit: number },
): Promise<{ items: LatePaymentQueueRow[]; nextCursor: LatePaymentCursor | null }> {
  const params: unknown[] = [];
  let where = "";
  if (input.cursor) {
    params.push(input.cursor.createdAt, input.cursor.id);
    where = ` AND (lc.created_at, lc.id) > ($1::timestamptz, $2::uuid)`;
  }
  params.push(input.limit + 1);
  const result = await db.query<LatePaymentQueueRow>(
    `${LATE_OPEN_SELECT}${where}
     ORDER BY lc.created_at ASC, lc.id ASC
     LIMIT $${params.length}`,
    params,
  );
  const items = result.rows.slice(0, input.limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      result.rows.length > input.limit && last
        ? { createdAt: last.createdAt, id: last.id }
        : null,
  };
}

export async function countLatePayments(db: DB): Promise<number> {
  const result = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count
       FROM payment_late_confirmations lc
      WHERE ${LATE_OPEN_WHERE}`,
  );
  return result.rows[0]?.count ?? 0;
}
