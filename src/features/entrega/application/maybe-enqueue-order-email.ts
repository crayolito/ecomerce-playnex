import type { Queryable } from "../data/db";
import { insertOrderEmailJob } from "../data/email-jobs";

/**
 * Decide si corresponde encolar el correo a partir del estado REAL en la DB
 * (no del `ReleaseOutcome`): una release repetida que no mueve contadores debe
 * evaluar igual, y el dedup de `jobs` decide si se envía.
 *
 * - manual pendiente: hay al menos un ítem `manual_chat` en `awaiting_manual`.
 * - automático listo: hay al menos un ítem automático, ninguno cancelado y
 *   todos los automáticos están `delivered` (un `failed`/`pending` no dispara).
 */

const MANUAL_PENDING_SQL = `SELECT 1
FROM order_items
WHERE order_id = $1
  AND fulfillment_type = 'manual_chat'
  AND fulfillment_status = 'awaiting_manual'
LIMIT 1`;

const AUTOMATIC_READY_SQL = `SELECT count(*)::int AS total,
       count(*) FILTER (WHERE fulfillment_status = 'delivered')::int AS delivered,
       count(*) FILTER (WHERE fulfillment_status = 'cancelled')::int AS cancelled
FROM order_items
WHERE order_id = $1
  AND fulfillment_type IN ('own_stock', 'provider_code', 'provider_topup')`;

export async function maybeEnqueueManualPending(
  db: Queryable,
  orderId: string,
): Promise<boolean> {
  const pending = await db.query(MANUAL_PENDING_SQL, [orderId]);
  if ((pending.rowCount ?? 0) === 0) return false;
  return insertOrderEmailJob(db, { event: "pedido.manual_pendiente", orderId });
}

export async function maybeEnqueueAutomaticReady(
  db: Queryable,
  orderId: string,
): Promise<boolean> {
  const counts = await db.query<{ total: number; delivered: number; cancelled: number }>(
    AUTOMATIC_READY_SQL,
    [orderId],
  );
  const row = counts.rows[0];
  if (!row) return false;
  if (row.total === 0 || row.cancelled > 0 || row.delivered !== row.total) return false;
  return insertOrderEmailJob(db, { event: "pedido.automatico_listo", orderId });
}
