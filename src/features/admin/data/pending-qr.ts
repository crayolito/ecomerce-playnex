import "server-only";
import type { Pool } from "pg";

/**
 * Cola "Pagos por confirmar" (AC-ORD-17): solo `qr_bob` abierto, FIFO por
 * antigüedad. Allowlist de columnas: `qr_payload`/`raw_confirmation` no salen
 * de la BD (el payload del QR no se loguea ni se renderiza).
 */

type DB = Pick<Pool, "query">;

export type PendingQrPaymentRow = {
  paymentId: string;
  orderId: string;
  publicCode: string;
  amountExpected: string;
  currency: string;
  status: string;
  createdAt: string;
  expiresAt: string | null;
};

export type PendingQrCursor = { createdAt: string; id: string };

/** Única definición del filtro: el listado y el conteo del badge no pueden divergir. */
const PENDING_QR_WHERE = `p.method_code = 'qr_bob' AND p.status IN ('created', 'pending')`;

const PENDING_QR_SELECT = `SELECT p.id::text AS "paymentId",
       p.order_id::text AS "orderId",
       o.public_code AS "publicCode",
       p.amount_expected::text AS "amountExpected",
       p.currency,
       p.status,
       p.created_at::text AS "createdAt",
       p.expires_at::text AS "expiresAt"
  FROM payments p
  JOIN orders o ON o.id = p.order_id
 WHERE ${PENDING_QR_WHERE}`;

/** Keyset `(created_at, id)` para no perder filas nuevas entre páginas. */
export async function readPendingQrPayments(
  db: DB,
  input: { cursor?: PendingQrCursor; limit: number },
): Promise<{ items: PendingQrPaymentRow[]; nextCursor: PendingQrCursor | null }> {
  const params: unknown[] = [];
  let where = "";
  if (input.cursor) {
    params.push(input.cursor.createdAt, input.cursor.id);
    where = ` AND (p.created_at, p.id) > ($1::timestamptz, $2::uuid)`;
  }
  params.push(input.limit + 1);
  const result = await db.query<PendingQrPaymentRow>(
    `${PENDING_QR_SELECT}${where}
     ORDER BY p.created_at ASC, p.id ASC
     LIMIT $${params.length}`,
    params,
  );
  const items = result.rows.slice(0, input.limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      result.rows.length > input.limit && last
        ? { createdAt: last.createdAt, id: last.paymentId }
        : null,
  };
}

export async function countPendingQrPayments(db: DB): Promise<number> {
  const result = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM payments p WHERE ${PENDING_QR_WHERE}`,
  );
  return result.rows[0]?.count ?? 0;
}
