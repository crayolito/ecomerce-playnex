import "server-only";
import type { PoolClient } from "pg";
import { refundableBobByLine } from "./refund-proration";

/**
 * Lectura de líneas del pedido para reembolso por ítem (AC-R-01/AC-R-21).
 *
 * Centraliza el ORDEN de las líneas: el resto del redondeo del prorrateo va a
 * la ÚLTIMA, así que `request-refund` y `createRefund` deben leerlas igual o el
 * monto por línea deja de ser el mismo entre solicitud y rechazo automático.
 */
export type OrderLine = {
  itemId: string;
  lineTotal: string;
};

export type RefundableLine = OrderLine & {
  amountBob: string;
};

export async function loadOrderLines(
  db: PoolClient,
  orderId: string,
): Promise<OrderLine[]> {
  const result = await db.query<{ id: string; line_total: string }>(
    `SELECT id, line_total::text AS line_total
     FROM order_items
     WHERE order_id = $1
     ORDER BY created_at, id`,
    [orderId],
  );
  return result.rows.map((row) => ({
    itemId: row.id,
    lineTotal: row.line_total,
  }));
}

/** Mapa `itemId → monto reembolsable en BOB` para las líneas del pedido. */
export async function loadRefundableLines(
  db: PoolClient,
  input: {
    orderId: string;
    currency: "BOB" | "USD";
    fxRateToBob: string;
    paidBob: string;
  },
): Promise<RefundableLine[]> {
  const lines = await loadOrderLines(db, input.orderId);
  const amounts = refundableBobByLine({
    lines,
    paidBob: input.paidBob,
    currency: input.currency,
    fxRateToBob: input.fxRateToBob,
  });
  return lines.map((line) => ({ ...line, amountBob: amounts[line.itemId] }));
}
