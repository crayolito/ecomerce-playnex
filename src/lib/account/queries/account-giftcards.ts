import "server-only";
import type { Queryable } from "../../db/queryable";
import type { AccountGiftcardDTO, AccountGiftcardsDTO } from "../dto/types";

/**
 * Tope de filas del listado (design §10.4). El contenido se pide por ítem, así
 * que la lista no necesita paginar: es un resumen acotado.
 */
const LIST_LIMIT = 50;

type GiftcardRow = {
  order_item_id: string;
  product_title: string;
  variant_name: string;
  quantity: number;
  delivered_at: Date | string;
};

/**
 * Contenido digital entregado del usuario (AC-P5): sólo ítems de SUS pedidos,
 * con entrega `delivered` + `content_enc` presente, y filtro por
 * `order_items.fulfillment_type` (no por `deliveries.source`, que usa otro
 * vocabulario). Las entregas manuales (`manual_chat`) entregadas también
 * aparecen (S6) porque su contenido se revela igual. Nunca se selecciona
 * `deliveries.content_enc`.
 */
export async function loadAccountGiftcards(
  db: Queryable,
  userId: string,
): Promise<AccountGiftcardsDTO> {
  const result = await db.query<GiftcardRow>(
    `SELECT oi.id AS order_item_id, oi.product_title, oi.variant_name, oi.quantity,
            d.delivered_at
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       JOIN deliveries d ON d.order_item_id = oi.id AND d.status = 'delivered'
      WHERE o.user_id = $1
        AND oi.fulfillment_type IN ('own_stock', 'manual_chat', 'provider_code', 'provider_topup')
        AND d.content_enc IS NOT NULL
      ORDER BY d.delivered_at DESC, oi.id DESC
      LIMIT $2`,
    [userId, LIST_LIMIT],
  );

  const giftcards: AccountGiftcardDTO[] = result.rows.map((row) => ({
    orderItemId: row.order_item_id,
    productTitle: row.product_title,
    variantName: row.variant_name,
    quantity: row.quantity,
    deliveredAt: new Date(row.delivered_at).toISOString(),
  }));
  return { giftcards };
}
