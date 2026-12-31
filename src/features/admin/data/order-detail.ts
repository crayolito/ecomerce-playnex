import "server-only";
import type { Pool } from "pg";

/**
 * Detalle del pedido (AC-ORD-2/6, design §6.3). Allowlist: nunca
 * `deliveries.content_enc` ni `stock_units.payload_enc`; los ítems traen
 * `failure_reason` interno, no el contenido.
 */

type DB = Pick<Pool, "query">;

export type OrderDetailRow = {
  order: {
    id: string;
    publicCode: string;
    status: string;
    currency: string;
    buyerType: string;
    subtotal: string;
    discountTotal: string;
    total: string;
    needsAttention: boolean;
    createdAt: string;
    paidAt: string | null;
    completedAt: string | null;
    expiresAt: string | null;
    clientEmail: string | null;
    clientAnonymized: boolean;
    origin: string;
    createdByAdminId: string | null;
    createdByAdminEmail: string | null;
    createdByAdminAnonymized: boolean;
  };
  items: {
    id: string;
    productTitle: string;
    variantName: string;
    quantity: number;
    unitPrice: string;
    lineTotal: string;
    fulfillmentType: "own_stock" | "manual_chat" | "provider_code" | "provider_topup";
    provider: string | null;
    fulfillmentStatus: string;
    failureReason: string | null;
    isProviderFailure: boolean;
    canWalletRefund: boolean;
    refundStatus: "requested" | "approved" | "done" | "rejected" | null;
  }[];
  payments: {
    id: string;
    methodCode: string;
    status: string;
    amountExpected: string;
    currency: string;
    createdAt: string;
    confirmedAt: string | null;
  }[];
  refundIds: string[];
  conversationId: string | null;
};

export async function readOrderDetail(db: DB, orderId: string): Promise<OrderDetailRow | null> {
  const order = await db.query<OrderDetailRow["order"]>(
    `SELECT o.id::text AS "id",
            o.public_code AS "publicCode",
            o.status,
            o.currency,
            o.buyer_type AS "buyerType",
            o.subtotal::text AS "subtotal",
            o.discount_total::text AS "discountTotal",
            o.total::text AS "total",
            o.needs_attention AS "needsAttention",
            o.created_at::text AS "createdAt",
            o.paid_at::text AS "paidAt",
            o.completed_at::text AS "completedAt",
            o.expires_at::text AS "expiresAt",
            COALESCE(u.email::text, o.guest_email::text) AS "clientEmail",
            COALESCE(u.anonymized_at IS NOT NULL, false) AS "clientAnonymized",
            o.origin AS "origin",
            o.created_by_admin_id::text AS "createdByAdminId",
            admin_u.email::text AS "createdByAdminEmail",
            COALESCE(admin_u.anonymized_at IS NOT NULL, false) AS "createdByAdminAnonymized"
       FROM orders o
       LEFT JOIN users u ON u.id = o.user_id
       LEFT JOIN users admin_u ON admin_u.id = o.created_by_admin_id
      WHERE o.id = $1::uuid`,
    [orderId],
  );
  const row = order.rows[0];
  if (!row) return null;

  const [items, payments, refunds, conversations] = await Promise.all([
    db.query<OrderDetailRow["items"][number]>(
      `SELECT i.id::text AS "id",
              i.product_title AS "productTitle",
              i.variant_name AS "variantName",
              i.quantity,
              i.unit_price::text AS "unitPrice",
              i.line_total::text AS "lineTotal",
              i.fulfillment_type AS "fulfillmentType",
              CASE
                WHEN i.fulfillment_type IN ('provider_code', 'provider_topup')
                  THEN prv.provider
                ELSE NULL
              END AS "provider",
              i.fulfillment_status AS "fulfillmentStatus",
              i.failure_reason AS "failureReason",
              (
                i.fulfillment_status = 'failed'
                AND i.fulfillment_type IN ('provider_code', 'provider_topup')
              ) AS "isProviderFailure",
              (
                i.fulfillment_status = 'failed'
                AND i.fulfillment_type IN ('provider_code', 'provider_topup')
                AND o.user_id IS NOT NULL
                AND o.status IN ('paid', 'fulfilling')
                AND NOT EXISTS (
                  SELECT 1 FROM refunds rd
                  WHERE rd.order_item_id = i.id AND rd.status = 'done'
                )
              ) AS "canWalletRefund",
              rf.status AS "refundStatus"
         FROM order_items i
         JOIN orders o ON o.id = i.order_id
         LEFT JOIN product_variants pvar ON pvar.id = i.variant_id
         LEFT JOIN provider_variants prv ON prv.id = pvar.provider_variant_id
         LEFT JOIN LATERAL (
           SELECT r.status FROM refunds r
           WHERE r.order_item_id = i.id
           ORDER BY (r.status = 'done') DESC, r.created_at DESC, r.id DESC
           LIMIT 1
         ) rf ON true
        WHERE i.order_id = $1::uuid
        ORDER BY i.created_at ASC, i.id ASC`,
      [orderId],
    ),
    db.query<OrderDetailRow["payments"][number]>(
      `SELECT p.id::text AS "id",
              p.method_code AS "methodCode",
              p.status,
              p.amount_expected::text AS "amountExpected",
              p.currency,
              p.created_at::text AS "createdAt",
              p.confirmed_at::text AS "confirmedAt"
         FROM payments p
        WHERE p.order_id = $1::uuid
        ORDER BY p.created_at ASC, p.id ASC`,
      [orderId],
    ),
    db.query<{ id: string }>(
      `SELECT r.id::text AS "id" FROM refunds r WHERE r.order_id = $1::uuid ORDER BY r.created_at ASC, r.id ASC`,
      [orderId],
    ),
    db.query<{ id: string }>(
      `SELECT c.id::text AS "id" FROM conversations c WHERE c.order_id = $1::uuid
        ORDER BY c.created_at DESC, c.id DESC LIMIT 1`,
      [orderId],
    ),
  ]);

  return {
    order: row,
    items: items.rows,
    payments: payments.rows,
    refundIds: refunds.rows.map((r) => r.id),
    conversationId: conversations.rows[0]?.id ?? null,
  };
}
