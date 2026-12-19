import type { ItemStatus, ManualFulfillmentType } from "../domain/types";
import type { Queryable } from "./db";
import {
  isRetryableFailureReason,
} from "../domain/retry-policy";

/** Fila de la cola admin de entregas (awaiting_manual + failed). */
export type AdminDeliveryQueueRow = {
  id: string;
  orderId: string;
  orderNumero: string;
  clienteNombre: string;
  clienteEmail: string;
  productId: string;
  productoNombre: string;
  deliveryType: "manual" | "pool" | "automatico";
  manualFulfillmentType: ManualFulfillmentType | null;
  estado: "pendiente" | "entregado";
  purchasedAt: string;
  fulfillmentStatus: ItemStatus;
  canRetry: boolean;
  canRelease: boolean;
};

/** Ítem operativo embebido en el listado de pedidos: allowlist sin `failure_reason`. */
export type AdminOrderDeliveryItem = {
  id: string;
  productTitle: string;
  fulfillmentStatus: "awaiting_manual" | "failed";
  deliveryType: "manual" | "pool" | "automatico";
  manualFulfillmentType: ManualFulfillmentType | null;
  buyerInputFields: Array<{ label: string; value: string }>;
  quantity: number;
  canRetry: boolean;
  canRelease: boolean;
};

type RawRow = {
  id: string;
  order_id: string;
  public_code: string;
  full_name: string | null;
  email: string;
  variant_id: string;
  product_title: string;
  fulfillment_type: string;
  manual_fulfillment_type: ManualFulfillmentType | null;
  fulfillment_status: ItemStatus;
  failure_reason: string | null;
  created_at: Date;
};

function mapBuyerInputFields(
  input: Record<string, unknown> | null,
): Array<{ label: string; value: string }> {
  const fields: Array<{ label: string; value: string }> = [];
  for (const [label, rawValue] of Object.entries(input ?? {})) {
    if (fields.length >= 20) break;
    if (typeof rawValue !== "string") continue;
    const safeLabel = label.trim().slice(0, 40);
    const value = rawValue.trim().slice(0, 2000);
    if (safeLabel && value) fields.push({ label: safeLabel, value });
  }
  return fields;
}

/**
 * Cola operativa: ítems `awaiting_manual` y `failed` de pedidos vivos.
 * No expone contenido ni `payload_enc`/`content_enc`.
 */
/**
 * Ítems operativos (`awaiting_manual` / `failed`) de los pedidos de una página
 * del listado, agrupados por `orderId`. Solo pedidos vivos y sin exponer
 * `failure_reason`: los flags se calculan acá con la misma política que la cola.
 */
export async function listAdminDeliveryItemsByOrderIds(
  db: Queryable,
  orderIds: readonly string[],
): Promise<Map<string, AdminOrderDeliveryItem[]>> {
  const grouped = new Map<string, AdminOrderDeliveryItem[]>();
  if (orderIds.length === 0) return grouped;
  const result = await db.query<{
    id: string;
    order_id: string;
    product_title: string;
    fulfillment_type: string;
    manual_fulfillment_type: ManualFulfillmentType | null;
    fulfillment_status: "awaiting_manual" | "failed";
    input_data: Record<string, unknown>;
    quantity: number;
    failure_reason: string | null;
  }>(
    `SELECT oi.id, oi.order_id, oi.product_title, oi.fulfillment_type,
            p.manual_fulfillment_type, oi.fulfillment_status, oi.quantity,
            oi.input_data,
            oi.failure_reason
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     JOIN product_variants v ON v.id = oi.variant_id
     JOIN products p ON p.id = v.product_id
     WHERE oi.order_id = ANY($1::uuid[])
       AND oi.fulfillment_status IN ('awaiting_manual', 'failed')
       AND o.status NOT IN ('cancelled', 'expired')
     ORDER BY oi.created_at ASC, oi.id ASC`,
    [orderIds],
  );
  for (const row of result.rows) {
    const failed = row.fulfillment_status === "failed";
    const item: AdminOrderDeliveryItem = {
      id: row.id,
      productTitle: row.product_title,
      fulfillmentStatus: row.fulfillment_status,
      deliveryType:
        row.fulfillment_type === "manual_chat"
          ? "manual"
          : row.fulfillment_type === "own_stock" &&
              (row.manual_fulfillment_type === "account_pool" ||
                row.manual_fulfillment_type === "code_pool")
            ? "pool"
            : "automatico",
      manualFulfillmentType: row.manual_fulfillment_type,
      buyerInputFields:
        row.manual_fulfillment_type === "manual_topup"
          ? mapBuyerInputFields(row.input_data)
          : [],
      quantity: row.quantity,
      canRetry: failed && isRetryableFailureReason(row.failure_reason),
      canRelease: failed && row.fulfillment_type === "own_stock",
    };
    const list = grouped.get(row.order_id);
    if (list) list.push(item);
    else grouped.set(row.order_id, [item]);
  }
  return grouped;
}

export async function listAdminDeliveryQueue(
  db: Queryable,
): Promise<AdminDeliveryQueueRow[]> {
  const result = await db.query<RawRow>(
    `SELECT oi.id, oi.order_id, o.public_code,
            u.full_name,
            COALESCE(u.email::text, o.guest_email::text) AS email,
            oi.variant_id, oi.product_title, oi.fulfillment_type,
            p.manual_fulfillment_type,
            oi.fulfillment_status, oi.failure_reason, oi.created_at
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     JOIN product_variants v ON v.id = oi.variant_id
     JOIN products p ON p.id = v.product_id
     LEFT JOIN users u ON u.id = o.user_id
     WHERE oi.fulfillment_status IN ('awaiting_manual', 'failed')
       AND o.status NOT IN ('cancelled', 'expired')
     ORDER BY oi.created_at ASC, oi.id ASC`,
  );

  return result.rows.map((row) => {
    const failed = row.fulfillment_status === "failed";
    return {
      id: row.id,
      orderId: row.order_id,
      orderNumero: row.public_code,
      clienteNombre: row.full_name?.trim() || "Invitado",
      clienteEmail: row.email,
      productId: row.variant_id,
      productoNombre: row.product_title,
      deliveryType:
        row.fulfillment_type === "manual_chat"
          ? "manual"
          : row.fulfillment_type === "own_stock" &&
              (row.manual_fulfillment_type === "account_pool" ||
                row.manual_fulfillment_type === "code_pool")
            ? "pool"
            : "automatico",
      manualFulfillmentType: row.manual_fulfillment_type,
      estado: "pendiente",
      purchasedAt: row.created_at.toISOString(),
      fulfillmentStatus: row.fulfillment_status,
      canRetry: failed && isRetryableFailureReason(row.failure_reason),
      canRelease: failed && row.fulfillment_type === "own_stock",
    };
  });
}
