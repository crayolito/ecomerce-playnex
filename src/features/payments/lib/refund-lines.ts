import "server-only";
import type { PoolClient } from "pg";
import {
  RefundProrationError,
  refundAmountUsd,
  refundableBobByLine,
  refundableUsdByLine,
} from "./refund-proration";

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
  amountUsd: string;
};

export type RefundPricing = {
  currency: "BOB" | "USD";
  fxRateToBob: string;
  paidBob: string;
  orderTotal: string;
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

/** Mapa `itemId → monto reembolsable en BOB y USD` para las líneas del pedido. */
export async function loadRefundableLines(
  db: PoolClient,
  input: RefundPricing & { orderId: string },
): Promise<RefundableLine[]> {
  const lines = await loadOrderLines(db, input.orderId);
  const amounts = refundableBobByLine({
    lines,
    paidBob: input.paidBob,
    currency: input.currency,
    fxRateToBob: input.fxRateToBob,
  });
  const amountsUsd =
    input.currency === "USD"
      ? refundableUsdByLine({ lines, paidUsd: input.orderTotal })
      : null;
  return lines.map((line) => {
    const amountBob = amounts[line.itemId];
    return {
      ...line,
      amountBob,
      amountUsd: amountsUsd ? amountsUsd[line.itemId] : amountBob === "0.00" || amountBob.startsWith("-")
        ? "0.00"
        : refundUsdFor(input, null, amountBob),
    };
  });
}

/** USD to store on a refund row that covers `amountBob` of `line`. */
export function refundUsdFor(
  input: RefundPricing,
  line: RefundableLine | null,
  amountBob: string,
): string {
  return refundAmountUsd({
    currency: input.currency,
    fxRateToBob: input.fxRateToBob,
    amountBob,
    line,
    paidBob: input.paidBob,
    paidUsd: input.orderTotal,
  });
}

/** Stored USD of an existing refund, or the computed one when the row predates 0053. */
export async function resolveRefundAmountUsd(db: PoolClient, refundId: string): Promise<string> {
  const result = await db.query<{
    amount_usd: string | null;
    amount_bob: string;
    order_id: string;
    order_item_id: string | null;
    currency: "BOB" | "USD";
    fx: string;
    total: string;
    paid_bob: string;
  }>(
    `SELECT r.amount_usd::text AS amount_usd, r.amount_bob::text AS amount_bob,
            r.order_id, r.order_item_id, o.currency, o.fx_rate_to_bob::text AS fx,
            o.total::text AS total, p.amount_bob::text AS paid_bob
     FROM refunds r
     JOIN orders o ON o.id = r.order_id
     JOIN payments p ON p.id = r.payment_id
     WHERE r.id = $1`,
    [refundId],
  );
  const row = result.rows[0];
  if (row.amount_usd !== null) return row.amount_usd;
  const pricing = { currency: row.currency, fxRateToBob: row.fx, paidBob: row.paid_bob, orderTotal: row.total };
  let line: RefundableLine | null = null;
  if (row.currency === "USD" && row.order_item_id !== null) {
    try {
      const lines = await loadRefundableLines(db, { ...pricing, orderId: row.order_id });
      line = lines.find((candidate) => candidate.itemId === row.order_item_id) ?? null;
    } catch (err) {
      // Without refundable lines the share falls back to the whole payment, as in 0053.
      if (!(err instanceof RefundProrationError)) throw err;
    }
  }
  return refundUsdFor(pricing, line, row.amount_bob);
}
