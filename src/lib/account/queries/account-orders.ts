import "server-only";
import { buyerVariantVisibility } from "../../catalog/buyer-variant";
import type { Queryable } from "../../db/queryable";
import type { StoreCurrency } from "../../currency/store-currency";
import { resolveOrderDisplayMoney } from "../../currency/order-display";
import type {
  AccountOrderDTO,
  AccountOrderItemDTO,
  AccountOrderItemType,
  AccountOrderRefundStatus,
  AccountOrdersDTO,
} from "../dto/types";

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
  fx_rate_to_bob: string | null;
  item_id: string | null;
  product_title: string | null;
  variant_name: string | null;
  quantity: number | null;
  fulfillment_status: string | null;
  product_type: string | null;
  fulfillment_type: string | null;
  refund_status: string | null;
  delivered_at: Date | string | null;
  product_slug: string | null;
  image_public_id: string | null;
  image_version: number | null;
  image_width: number | null;
  image_height: number | null;
  has_digital_content: boolean | null;
};

function toProductType(raw: string | null): AccountOrderItemType {
  switch (raw) {
    case "manual_topup":
    case "code_pool":
    case "account_pool":
    case "manual_chat":
    case "provider":
    case "own_stock":
      return raw;
    default:
      return "manual_chat";
  }
}

function toRefundStatus(raw: string | null): AccountOrderRefundStatus | null {
  switch (raw) {
    case "requested":
    case "approved":
    case "done":
    case "rejected":
      return raw;
    default:
      return null;
  }
}

function itemFrom(row: OrderRow): AccountOrderItemDTO | null {
  if (!row.item_id || row.product_title == null || row.variant_name == null) return null;
  return {
    id: row.item_id,
    productTitle: row.product_title,
    variantName: row.variant_name,
    ...buyerVariantVisibility(row.product_type, row.fulfillment_type),
    quantity: row.quantity ?? 0,
    fulfillmentStatus: row.fulfillment_status ?? "pending",
    productType: toProductType(row.product_type),
    refundStatus: toRefundStatus(row.refund_status),
    deliveredAt: row.delivered_at == null ? null : new Date(row.delivered_at).toISOString(),
    productSlug: row.product_slug,
    imagePublicId: row.image_public_id,
    imageVersion: row.image_version,
    imageWidth: row.image_width,
    imageHeight: row.image_height,
    hasDigitalContent: row.has_digital_content === true,
  };
}

/**
 * Lista propia de pedidos (AC-P3/P4): SIEMPRE `user_id = $1` (la sesión es la
 * única fuente del id). Paginación por `(created_at, id)` — sin duplicados ni
 * saltos entre páginas. Nunca selecciona `access_token_hash`, `guest_email`,
 * `guest_phone`, `failure_reason`, `refunds.reason` ni `refunds.external_ref`.
 */
export async function loadAccountOrders(
  db: Queryable,
  userId: string,
  cursorRaw?: string | null,
  statuses?: string[] | null,
  viewCurrency?: StoreCurrency,
): Promise<AccountOrdersDTO> {
  const cursor = parseCursor(cursorRaw);
  const result = await db.query<OrderRow>(
    `WITH page AS (
       SELECT id, public_code, status, created_at, currency, total::text AS total,
              fx_rate_to_bob::text AS fx_rate_to_bob
         FROM orders
        WHERE user_id = $1
          AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, $3::uuid))
          AND ($5::text[] IS NULL OR status = ANY($5::text[]))
        ORDER BY created_at DESC, id DESC
        LIMIT $4
     )
     SELECT p.id, p.public_code, p.status, p.created_at, p.currency, p.total,
            p.fx_rate_to_bob,
            oi.id AS item_id, oi.product_title, oi.variant_name, oi.quantity,
            oi.fulfillment_status, oi.fulfillment_type,
            CASE
              WHEN ptype.manual_fulfillment_type IN ('manual_topup', 'code_pool', 'account_pool')
                THEN ptype.manual_fulfillment_type
              WHEN oi.fulfillment_type IN ('provider_code', 'provider_topup') THEN 'provider'
              WHEN oi.fulfillment_type = 'own_stock' THEN 'own_stock'
              ELSE 'manual_chat'
            END AS product_type,
            rf.status AS refund_status,
            d.delivered_at,
            pr.slug AS product_slug,
            cover.public_id AS image_public_id, cover.version AS image_version,
            cover.width AS image_width, cover.height AS image_height,
            (d.content_enc IS NOT NULL) AS has_digital_content
       FROM page p
       LEFT JOIN order_items oi ON oi.order_id = p.id
       LEFT JOIN deliveries d ON d.order_item_id = oi.id AND d.status = 'delivered'
       LEFT JOIN product_variants pv ON pv.id = oi.variant_id
       LEFT JOIN products pr ON pr.id = pv.product_id AND pr.deleted_at IS NULL
       LEFT JOIN products ptype ON ptype.id = pv.product_id
       LEFT JOIN LATERAL (
         SELECT r.status
           FROM refunds r
          WHERE r.order_item_id = oi.id
          ORDER BY r.created_at DESC, r.id DESC
          LIMIT 1
       ) rf ON true
       LEFT JOIN LATERAL (
         SELECT i.public_id, i.version, i.width, i.height
           FROM product_images i
          WHERE i.product_id = pv.product_id
          ORDER BY i.is_cover DESC, i.position, i.created_at, i.id
          LIMIT 1
       ) cover ON true
      ORDER BY p.created_at DESC, p.id DESC, oi.created_at ASC`,
    [userId, cursor?.createdAt ?? null, cursor?.id ?? null, PAGE_SIZE, statuses ?? null],
  );

  const byId = new Map<string, AccountOrderDTO>();
  for (const row of result.rows) {
    let order = byId.get(row.id);
    if (!order) {
      const orderCurrency: StoreCurrency = row.currency === "USD" ? "USD" : "BOB";
      const display = resolveOrderDisplayMoney({
        amount: row.total,
        orderCurrency,
        fxRateToBob: row.fx_rate_to_bob,
        viewCurrency: viewCurrency ?? orderCurrency,
      });
      order = {
        id: row.id,
        publicCode: row.public_code,
        status: row.status,
        createdAt: new Date(row.created_at).toISOString(),
        currency: row.currency,
        total: row.total,
        displayTotal: display.amount,
        displayCurrency: display.currency,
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
