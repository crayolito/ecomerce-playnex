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

export type ManualStockLine = {
  variantId: string;
  quantity: number;
  fulfillmentType: string;
  /** `null` = stock ilimitado; solo aplica a `manual_chat`. */
  stockQuantity: number | null;
};

/**
 * Descuenta `product_variants.stock_quantity` de las líneas `manual_chat` con
 * tope (NULL = ilimitado). El UPDATE condicional es atómico: si otro pedido
 * consumió las unidades, no filtra filas y falla con INSUFFICIENT_STOCK (la TX
 * del pedido hace ROLLBACK). Agrupa por variante y ordena por id para evitar
 * deadlocks entre pedidos con las mismas variantes en distinto orden.
 */
export async function decrementManualStock(input: {
  db: Queryable;
  lines: readonly ManualStockLine[];
}): Promise<void> {
  const totals = new Map<string, number>();
  for (const line of input.lines) {
    if (line.fulfillmentType !== "manual_chat" || line.stockQuantity === null) {
      continue;
    }
    totals.set(line.variantId, (totals.get(line.variantId) ?? 0) + line.quantity);
  }
  const ordered = [...totals.entries()].sort(([a], [b]) => a.localeCompare(b));
  for (const [variantId, quantity] of ordered) {
    const result = await input.db.query<{ id: string }>(
      `UPDATE product_variants
       SET stock_quantity = stock_quantity - $2,
           updated_at = now()
       WHERE id = $1
         AND fulfillment_type = 'manual_chat'
         AND stock_quantity IS NOT NULL
         AND stock_quantity >= $2
       RETURNING id`,
      [variantId, quantity],
    );
    if (affectedRowCount(result) < 1) {
      throw new BusinessError(INSUFFICIENT_STOCK);
    }
  }
}

/**
 * Libera reserved solo si el pedido aún sostiene esa reserva vía ciclo de vida
 * (`expired` tras expireOrder, `cancelled` tras reject). Pedido `paid` = no-op
 * (AC-E Checkout / AC-G5 Antifraude: stock reserved intacto). También restaura
 * `stock_quantity` de los ítems `manual_chat` y los marca `cancelled` en la
 * misma sentencia, para que un segundo llamado sea idempotente.
 */
export async function releaseStockForOrder(input: {
  db: Queryable;
  orderId: string;
}): Promise<number> {
  const result = await input.db.query<{ n?: number }>(
    `WITH cancelled_items AS (
       UPDATE order_items oi
       SET fulfillment_status = 'cancelled',
           updated_at = now()
       FROM orders o
       WHERE oi.order_id = $1
         AND o.id = oi.order_id
         AND o.status IN ('expired', 'cancelled')
         AND oi.fulfillment_type = 'manual_chat'
         AND oi.fulfillment_status IN ('pending', 'reserved', 'processing', 'awaiting_manual')
       RETURNING oi.variant_id, oi.quantity
     ),
     restore_totals AS (
       SELECT variant_id, SUM(quantity)::int AS qty
       FROM cancelled_items
       GROUP BY variant_id
     ),
     restored AS (
       UPDATE product_variants v
       SET stock_quantity = v.stock_quantity + restore_totals.qty,
           updated_at = now()
       FROM restore_totals
       WHERE v.id = restore_totals.variant_id
         AND v.stock_quantity IS NOT NULL
       RETURNING restore_totals.qty
     ),
     released AS (
       UPDATE stock_units su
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
       RETURNING su.id
     )
     SELECT (
       (SELECT count(*)::int FROM released)
       + (SELECT COALESCE(SUM(qty), 0)::int FROM restored)
     ) AS n`,
    [input.orderId],
  );
  const row = result.rows[0];
  if (typeof row?.n === "number") return row.n;
  return affectedRowCount(result);
}
