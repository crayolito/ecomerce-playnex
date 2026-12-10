import "server-only";
import type { Queryable } from "../../db/queryable";
import type { AccountOrderDTO, AccountOrderItemDTO, AccountOrdersDTO } from "../dto/types";

const PAGE_SIZE = 20;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Cursor = { createdAt: string; id: string };

/** Cursor opaco de paginación: `createdAt|id` (orden `(created_at, id) DESC`). */
function parseCursor(raw: string | null | undefined): Cursor | null {
  if (!raw) return null;
  const separator = raw.lastIndexOf("|");
  if (separator <= 0) return null;
  const createdAt = raw.slice(0, separator);
  const id = raw.slice(separator + 1);
  // Un cursor manipulado no debe llegar a `$2::uuid` (500): se ignora y se sirve la primera página.
  if (!UUID_RE.test(id)) return null;
  const parsed = new Date(createdAt);
  if (Number.isNaN(parsed.getTime())) return null;
  return { createdAt: parsed.toISOString(), id };
}

function encodeCursor(order: AccountOrderDTO): string {
  return `${order.createdAt}|${order.id}`;
}

type OrderRow = {
  id: string;
  public_code: string;
  status: string;
  created_at: Date | string;
  currency: string;
  total: string;
  item_id: string | null;
  product_title: string | null;
  variant_name: string | null;
  quantity: number | null;
  fulfillment_status: string | null;
  delivered_at: Date | string | null;
};

function itemFrom(row: OrderRow): AccountOrderItemDTO | null {
  if (!row.item_id || row.product_title == null || row.variant_name == null) return null;
  return {
    id: row.item_id,
    productTitle: row.product_title,
    variantName: row.variant_name,
    quantity: row.quantity ?? 0,
    fulfillmentStatus: row.fulfillment_status ?? "pending",
    deliveredAt: row.delivered_at == null ? null : new Date(row.delivered_at).toISOString(),
  };
}

/**
 * Lista propia de pedidos (AC-P3/P4): SIEMPRE `user_id = $1` (la sesión es la
 * única fuente del id). Paginación por `(created_at, id)` — sin duplicados ni
 * saltos entre páginas. Nunca selecciona `access_token_hash`, `guest_email`,
 * `guest_phone` ni `failure_reason`.
 */
export async function loadAccountOrders(
  db: Queryable,
  userId: string,
  cursorRaw?: string | null,
): Promise<AccountOrdersDTO> {
  const cursor = parseCursor(cursorRaw);
  const result = await db.query<OrderRow>(
    `WITH page AS (
       SELECT id, public_code, status, created_at, currency, total::text AS total
         FROM orders
        WHERE user_id = $1
          AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, $3::uuid))
        ORDER BY created_at DESC, id DESC
        LIMIT $4
     )
     SELECT p.id, p.public_code, p.status, p.created_at, p.currency, p.total,
            oi.id AS item_id, oi.product_title, oi.variant_name, oi.quantity,
            oi.fulfillment_status, d.delivered_at
       FROM page p
       LEFT JOIN order_items oi ON oi.order_id = p.id
       LEFT JOIN deliveries d ON d.order_item_id = oi.id AND d.status = 'delivered'
      ORDER BY p.created_at DESC, p.id DESC, oi.created_at ASC`,
    [userId, cursor?.createdAt ?? null, cursor?.id ?? null, PAGE_SIZE],
  );

  const byId = new Map<string, AccountOrderDTO>();
  for (const row of result.rows) {
    let order = byId.get(row.id);
    if (!order) {
      order = {
        id: row.id,
        publicCode: row.public_code,
        status: row.status,
        createdAt: new Date(row.created_at).toISOString(),
        currency: row.currency,
        total: row.total,
        items: [],
      };
      byId.set(row.id, order);
    }
    const item = itemFrom(row);
    if (item) order.items.push(item);
  }

  const orders = [...byId.values()];
  const nextCursor = orders.length === PAGE_SIZE ? encodeCursor(orders[orders.length - 1]) : null;
  return { orders, nextCursor };
}
