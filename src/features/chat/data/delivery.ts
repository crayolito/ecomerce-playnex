import type { ManualFulfillmentType } from "../../entrega/domain/types";
import type { Queryable } from "../../entrega/data/db";

export type ManualChatItemRow = {
  id: string;
  orderId: string;
  productTitle: string;
  variantName: string;
  manualFulfillmentType: ManualFulfillmentType | null;
  quantity: number;
  fulfillmentStatus: string;
};

/** Ítems `awaiting_manual` del pedido, en orden estable (contexto S7). */
export async function listAwaitingManualItemsByOrder(
  db: Queryable,
  orderId: string,
): Promise<ManualChatItemRow[]> {
  const result = await db.query<{
    id: string;
    order_id: string;
    product_title: string;
    variant_name: string;
    manual_fulfillment_type: ManualFulfillmentType | null;
    quantity: number;
    fulfillment_status: string;
  }>(
    `SELECT oi.id, oi.order_id, oi.product_title, oi.variant_name,
            p.manual_fulfillment_type, oi.quantity, oi.fulfillment_status
     FROM order_items oi
     JOIN product_variants v ON v.id = oi.variant_id
     JOIN products p ON p.id = v.product_id
     WHERE oi.order_id = $1
       AND oi.fulfillment_status = 'awaiting_manual'
       AND oi.fulfillment_type = 'manual_chat'
     ORDER BY oi.created_at ASC, oi.id ASC`,
    [orderId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    orderId: row.order_id,
    productTitle: row.product_title,
    variantName: row.variant_name,
    manualFulfillmentType: row.manual_fulfillment_type,
    quantity: row.quantity,
    fulfillmentStatus: row.fulfillment_status,
  }));
}
