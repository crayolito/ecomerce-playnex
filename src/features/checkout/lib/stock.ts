import "server-only";
import { INSUFFICIENT_STOCK } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { Queryable } from "../../product-detail/lib/price-fx";

/** pg a veces omite rowCount; rows.length es el respaldo. */
export function affectedRowCount(result: {
  rowCount?: number | null;
  rows: readonly unknown[];
}): number {
  if (result.rowCount != null) return result.rowCount;
  return result.rows.length;
}

/**
 * Reserva unidades own_stock con SKIP LOCKED (misma TX que el pedido).
 * `order_item_id` obligatorio en estado reserved (CHECK baseline).
 */
export async function reserveOwnStock(input: {
  db: Queryable;
  variantId: string;
  orderItemId: string;
  quantity: number;
  reservedUntil: Date;
}): Promise<void> {
  const result = await input.db.query<{ id: string }>(
    `WITH picked AS (
       SELECT id
       FROM stock_units
       WHERE variant_id = $1
         AND status = 'available'
       ORDER BY created_at ASC, id ASC
       FOR UPDATE SKIP LOCKED
       LIMIT $2
     )
     UPDATE stock_units su
     SET status = 'reserved',
         order_item_id = $3,
         reserved_until = $4,
         updated_at = now()
     FROM picked
     WHERE su.id = picked.id
     RETURNING su.id`,
    [
      input.variantId,
      input.quantity,
      input.orderItemId,
      input.reservedUntil.toISOString(),
    ],
  );
  if (affectedRowCount(result) < input.quantity) {
    throw new BusinessError(INSUFFICIENT_STOCK);
  }
}

/**
 * Libera reserved solo si el pedido aún sostiene esa reserva vía ciclo de vida
 * (`expired` tras expireOrder, `cancelled` tras reject). Pedido `paid` = no-op
 * (AC-E Checkout / AC-G5 Antifraude: stock reserved intacto).
 */
export async function releaseStockForOrder(input: {
  db: Queryable;
  orderId: string;
}): Promise<number> {
  const result = await input.db.query<{ id: string }>(
    `UPDATE stock_units su
     SET status = 'available',
         order_item_id = NULL,
         reserved_until = NULL,
         updated_at = now()
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     WHERE oi.order_id = $1
       AND su.order_item_id = oi.id
       AND su.status = 'reserved'
       AND o.status IN ('expired', 'cancelled')
     RETURNING su.id`,
    [input.orderId],
  );
  return affectedRowCount(result);
}
