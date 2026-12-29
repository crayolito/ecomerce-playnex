import "server-only";
import { buyerVariantVisibility } from "../../../../lib/catalog/buyer-variant";
import { getAppUrl } from "../../../../lib/email/app-url";
import { deliveryTypeLabel, itemStatusLabel } from "../../../../lib/email/labels";
import type { OrderEmailSystemBlock, OrderEmailSystemItem } from "../../../../lib/email/types";
import { formatMoney } from "../../../../lib/currency/money";
import { isStoreCurrency } from "../../../../lib/currency/store-currency";
import type { Queryable } from "../../../entrega/data/db";
import { getSupportContact } from "../../../entrega/data/settings";

/**
 * Datos del correo de pedido (AC-EM-15/AC-EM-19). Lector deliberadamente
 * separado de `getOrderDeliveryView`: el correo nunca necesita el contenido
 * entregado, así que **no** toca `deliveries`, `content_enc`, `input_data` ni
 * `failure_reason`. Cualquier JOIN a esas columnas es una regresión de
 * seguridad, no un detalle de performance.
 */
export type OrderEmailData = {
  /** `users.email` del registrado o `guest_email` del invitado; `""` si no hay. */
  to: string;
  isGuest: boolean;
  /** `users.full_name` normalizado; el worker cae a `"cliente"` si viene vacío. */
  fullName: string;
  orderCode: string;
  orderTotal: string;
  items: readonly OrderEmailSystemItem[];
  /**
   * Bloque de sistema del correo. `orderUrl` queda vacío: lo completa el worker
   * (U-17) porque el invitado necesita un token emitido en runtime.
   */
  system: OrderEmailSystemBlock;
};

type OrderEmailRow = {
  public_code: string;
  currency: string;
  total: string;
  user_id: string | null;
  guest_email: string | null;
  user_email: string | null;
  full_name: string | null;
  product_title: string | null;
  variant_name: string | null;
  quantity: number | null;
  line_total: string | null;
  fulfillment_status: string | null;
  fulfillment_type: string | null;
  manual_fulfillment_type: string | null;
};

/**
 * Una sola query con allowlist de columnas (orders + users + order_items + product type).
 * `null` si el pedido no existe; un pedido sin ítems devuelve `items: []`.
 */
const SELECT_ORDER_EMAIL = `SELECT o.public_code, o.currency, o.total,
       o.user_id, o.guest_email,
       u.email AS user_email, u.full_name,
       oi.product_title, oi.variant_name, oi.quantity, oi.line_total,
       oi.fulfillment_status, oi.fulfillment_type, p.manual_fulfillment_type
FROM orders o
LEFT JOIN users u ON u.id = o.user_id
LEFT JOIN order_items oi ON oi.order_id = o.id
LEFT JOIN product_variants v ON v.id = oi.variant_id
LEFT JOIN products p ON p.id = v.product_id
WHERE o.id = $1
ORDER BY oi.created_at ASC, oi.id ASC`;

function emptyStringOrNull(value: string | null): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export async function loadOrderEmailData(
  db: Queryable,
  orderId: string,
): Promise<OrderEmailData | null> {
  const result = await db.query<OrderEmailRow>(SELECT_ORDER_EMAIL, [orderId]);
  const head = result.rows[0];
  if (!head) return null;

  const currency = head.currency;
  if (!isStoreCurrency(currency)) return null;

  const items: OrderEmailSystemItem[] = [];
  for (const row of result.rows) {
    if (
      row.product_title === null ||
      row.variant_name === null ||
      row.quantity === null ||
      row.line_total === null ||
      row.fulfillment_status === null ||
      row.fulfillment_type === null
    ) {
      continue;
    }
    items.push({
      productTitle: row.product_title,
      variantName: row.variant_name,
      ...buyerVariantVisibility(row.manual_fulfillment_type, row.fulfillment_type),
      quantity: row.quantity,
      lineTotal: formatMoney(row.line_total, currency),
      statusLabel: itemStatusLabel(row.fulfillment_status),
      deliveryLabel: deliveryTypeLabel(row.fulfillment_type),
    });
  }

  const support = await getSupportContact(db);
  const appUrl = getAppUrl();
  const isGuest = head.user_id === null;
  const to = emptyStringOrNull(head.user_email) ?? emptyStringOrNull(head.guest_email) ?? "";
  const orderTotal = formatMoney(head.total, currency);

  return {
    to,
    isGuest,
    fullName: emptyStringOrNull(head.full_name) ?? "",
    orderCode: head.public_code,
    orderTotal,
    items,
    system: {
      orderCode: head.public_code,
      items,
      total: orderTotal,
      orderUrl: "",
      supportUrl: `${appUrl}/soporte`,
      supportEmail: emptyStringOrNull(support.email),
    },
  };
}
