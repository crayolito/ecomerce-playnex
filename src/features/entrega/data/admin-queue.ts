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
  deliveryType: "manual" | "automatico";
  manualFulfillmentType: ManualFulfillmentType | null;
  estado: "pendiente" | "entregado";
  purchasedAt: string;
  fulfillmentStatus: ItemStatus;
  canRetry: boolean;
  canRelease: boolean;
};

export type AdminDeliveryRefundStatus =
  | "requested"
  | "approved"
  | "done"
  | "rejected";

/** Ítem operativo embebido en el listado de pedidos: allowlist sin `failure_reason`. */
export type AdminOrderDeliveryItem = {
  id: string;
  productTitle: string;
  fulfillmentStatus: "awaiting_manual" | "failed" | "cancelled";
  deliveryType: "manual" | "automatico";
  manualFulfillmentType: ManualFulfillmentType | null;
  buyerInputFields: Array<{ label: string; value: string }>;
  quantity: number;
  canRetry: boolean;
  canRelease: boolean;
  /** S9: fallo de proveedor (ítem `failed` de `provider_code|provider_topup`). */
  isProviderFailure: boolean;
  /** S9: el admin puede reembolsar a billetera (registrado, pedido vivo, sin done). */
  canWalletRefund: boolean;
  /** S9: pedido de invitado (el reembolso se coordina por el medio original). */
  isGuestOrder: boolean;
  /** Último estado relevante de refund del ítem (`done` ⇒ «Reembolsado»). */
  refundStatus: AdminDeliveryRefundStatus | null;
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
    fulfillment_status: "awaiting_manual" | "failed" | "cancelled";
    input_data: Record<string, unknown>;
    quantity: number;
    failure_reason: string | null;
    order_status: string;
    is_guest_order: boolean;
    refund_status: string | null;
  }>(
    `SELECT oi.id, oi.order_id, oi.product_title, oi.fulfillment_type,
            p.manual_fulfillment_type, oi.fulfillment_status, oi.quantity,
            oi.input_data,
            oi.failure_reason,
            o.status AS order_status,
            (o.user_id IS NULL) AS is_guest_order,
            CASE
              WHEN EXISTS (
                SELECT 1 FROM refunds rd
                WHERE rd.order_item_id = oi.id AND rd.status = 'done'
              ) THEN 'done'
              ELSE (
                SELECT r.status FROM refunds r
                WHERE r.order_item_id = oi.id
                ORDER BY r.created_at DESC, r.id DESC
                LIMIT 1
              )
            END AS refund_status
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     JOIN product_variants v ON v.id = oi.variant_id
     JOIN products p ON p.id = v.product_id
     WHERE oi.order_id = ANY($1::uuid[])
       AND (
         oi.fulfillment_status IN ('awaiting_manual', 'failed')
         OR (
           oi.fulfillment_status = 'cancelled'
           AND EXISTS (
             SELECT 1 FROM refunds rd
             WHERE rd.order_item_id = oi.id AND rd.status = 'done'
           )
         )
       )
       AND o.status NOT IN ('cancelled', 'expired')
     ORDER BY oi.created_at ASC, oi.id ASC`,
    [orderIds],
  );
  for (const row of result.rows) {
    const failed = row.fulfillment_status === "failed";
    const refundStatus = isDeliveryRefundStatus(row.refund_status)
      ? row.refund_status
      : null;
    const isProviderFailure =
      failed &&
      (row.fulfillment_type === "provider_code" ||
        row.fulfillment_type === "provider_topup");
    const orderAlive =
      row.order_status === "paid" || row.order_status === "fulfilling";
    const item: AdminOrderDeliveryItem = {
      id: row.id,
      productTitle: row.product_title,
      fulfillmentStatus: row.fulfillment_status,
      deliveryType:
        row.fulfillment_type === "manual_chat" ? "manual" : "automatico",
      manualFulfillmentType: row.manual_fulfillment_type,
      buyerInputFields:
        row.manual_fulfillment_type === "manual_topup"
          ? mapBuyerInputFields(row.input_data)
          : [],
      quantity: row.quantity,
      canRetry: failed && isRetryableFailureReason(row.failure_reason),
      canRelease: failed && row.fulfillment_type === "own_stock",
      isProviderFailure,
      canWalletRefund:
        isProviderFailure &&
        !row.is_guest_order &&
        refundStatus !== "done" &&
        orderAlive,
      isGuestOrder: row.is_guest_order,
      refundStatus,
    };
    const list = grouped.get(row.order_id);
    if (list) list.push(item);
    else grouped.set(row.order_id, [item]);
  }
  return grouped;
}

function isDeliveryRefundStatus(
  value: string | null,
): value is AdminDeliveryRefundStatus {
  return (
    value === "requested" ||
    value === "approved" ||
    value === "done" ||
    value === "rejected"
  );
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
        row.fulfillment_type === "manual_chat" ? "manual" : "automatico",
      manualFulfillmentType: row.manual_fulfillment_type,
      estado: "pendiente",
      purchasedAt: row.created_at.toISOString(),
      fulfillmentStatus: row.fulfillment_status,
      canRetry: failed && isRetryableFailureReason(row.failure_reason),
      canRelease: failed && row.fulfillment_type === "own_stock",
    };
  });
}
