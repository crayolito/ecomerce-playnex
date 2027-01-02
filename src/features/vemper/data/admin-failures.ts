import type { Queryable } from "../../entrega";

/**
 * Cola admin de fallos de proveedores (7.3, U7): encargos que necesitan una
 * decisión humana. Token-only para el cliente: el comprador nunca ve el nombre
 * ni ids del proveedor (NV — 7.5), sólo su código de orden y el motivo técnico.
 */
export type AdminProviderFailure = {
  id: string;
  provider: string;
  status: "failed" | "requires_action";
  lastError: string | null;
  retryCount: number;
  orderId: string | null;
  orderPublicCode: string | null;
  updatedAt: string;
  /** S9: ítem de pedido asociado para mostrar copy y reembolsar a billetera. */
  orderItemId: string | null;
  productTitle: string | null;
  fulfillmentStatus: string | null;
  isProviderFailure: boolean;
  canWalletRefund: boolean;
  isGuestOrder: boolean;
  refundStatus: "requested" | "approved" | "done" | "rejected" | null;
};

type Row = {
  id: string;
  provider: string;
  status: AdminProviderFailure["status"];
  last_error: string | null;
  retry_count: number;
  order_id: string | null;
  order_public_code: string | null;
  updated_at: string;
  order_item_id: string | null;
  product_title: string | null;
  fulfillment_status: string | null;
  fulfillment_type: string | null;
  is_guest_order: boolean | null;
  order_status: string | null;
  refund_status: string | null;
};

function isRefundStatus(value: string | null): value is NonNullable<AdminProviderFailure["refundStatus"]> {
  return (
    value === "requested" ||
    value === "approved" ||
    value === "done" ||
    value === "rejected"
  );
}

function toFailure(row: Row): AdminProviderFailure {
  const isProviderFailure =
    row.fulfillment_status === "failed" &&
    (row.fulfillment_type === "provider_code" ||
      row.fulfillment_type === "provider_topup");
  const isGuestOrder = row.is_guest_order === true;
  const refundStatus = isRefundStatus(row.refund_status) ? row.refund_status : null;
  const orderAlive = row.order_status === "paid" || row.order_status === "fulfilling";
  return {
    id: row.id,
    provider: row.provider,
    status: row.status,
    lastError: row.last_error,
    retryCount: row.retry_count,
    orderId: row.order_id,
    orderPublicCode: row.order_public_code,
    updatedAt: row.updated_at,
    orderItemId: row.order_item_id,
    productTitle: row.product_title,
    fulfillmentStatus: row.fulfillment_status,
    isProviderFailure,
    canWalletRefund:
      isProviderFailure && !isGuestOrder && refundStatus !== "done" && orderAlive,
    isGuestOrder,
    refundStatus,
  };
}

const FAILURE_SELECT = `
  SELECT po.id, po.provider, po.status, po.last_error, po.retry_count,
         o.id::text AS order_id,
         o.public_code AS order_public_code, po.updated_at::text AS updated_at,
         oi.id::text AS order_item_id,
         oi.product_title,
         oi.fulfillment_status,
         oi.fulfillment_type,
         (o.id IS NOT NULL AND o.user_id IS NULL) AS is_guest_order,
         o.status AS order_status,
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
  FROM provider_orders po
  LEFT JOIN order_items oi ON oi.id = po.order_item_id
  LEFT JOIN orders o ON o.id = oi.order_id`;

/**
 * Encargos vivos para la cola admin: `failed` (agotados o definitivos) y
 * `requires_action` (edad máxima). Keyset por `updated_at DESC` (C6) con límite.
 */
export async function listProviderFailures(
  db: Queryable,
  input: { limit?: number; provider?: string } = {},
): Promise<AdminProviderFailure[]> {
  const limit = Math.min(100, Math.max(1, input.limit ?? 50));
  const params: unknown[] = [limit];
  let providerClause = "";
  if (input.provider) {
    params.push(input.provider);
    providerClause = ` AND po.provider = $${params.length}`;
  }
  const result = await db.query<Row>(
    `${FAILURE_SELECT}
     WHERE po.status IN ('failed', 'requires_action')${providerClause}
     ORDER BY po.updated_at DESC
     LIMIT $1::int`,
    params,
  );
  return result.rows.map(toFailure);
}

/** Una fila de la cola (para la mutación de resolución, con guard de estado). */
export async function getProviderFailure(
  db: Queryable,
  id: string,
): Promise<AdminProviderFailure | null> {
  const result = await db.query<Row>(
    `${FAILURE_SELECT}
     WHERE po.id = $1::uuid`,
    [id],
  );
  const row = result.rows[0];
  return row && (row.status === "failed" || row.status === "requires_action")
    ? toFailure(row)
    : null;
}
