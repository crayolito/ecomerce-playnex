import type {
  FulfillmentType,
  ItemStatus,
  ManualFulfillmentType,
} from "../domain/types";
import type { Queryable } from "./db";

export type LockedOrderItem = {
  id: string;
  orderId: string;
  variantId: string;
  productTitle: string;
  variantName: string;
  fulfillmentType: FulfillmentType;
  manualFulfillmentType: ManualFulfillmentType | null;
  fulfillmentStatus: ItemStatus;
  quantity: number;
  inputData: Record<string, unknown>;
  providerVariantId: string | null;
  externalPriceId: string | null;
  /** Proveedor real de la variante (A-2): alimenta `isAvailable` y el intent. */
  provider: string | null;
  failureReason: string | null;
};

type RawItemRow = {
  id: string;
  order_id: string;
  variant_id: string;
  product_title: string;
  variant_name: string;
  fulfillment_type: FulfillmentType;
  manual_fulfillment_type: ManualFulfillmentType | null;
  fulfillment_status: ItemStatus;
  quantity: number;
  input_data: Record<string, unknown>;
  provider_variant_id: string | null;
  external_price_id: string | null;
  provider: string | null;
  failure_reason: string | null;
};

function mapItem(row: RawItemRow): LockedOrderItem {
  return {
    id: row.id,
    orderId: row.order_id,
    variantId: row.variant_id,
    productTitle: row.product_title,
    variantName: row.variant_name,
    fulfillmentType: row.fulfillment_type,
    manualFulfillmentType: row.manual_fulfillment_type,
    fulfillmentStatus: row.fulfillment_status,
    quantity: row.quantity,
    inputData: row.input_data ?? {},
    providerVariantId: row.provider_variant_id,
    externalPriceId: row.external_price_id,
    provider: row.provider,
    failureReason: row.failure_reason,
  };
}

const SELECT_ITEM = `SELECT oi.id, oi.order_id, oi.variant_id, oi.product_title, oi.variant_name,
       oi.fulfillment_type, oi.fulfillment_status, oi.quantity, oi.input_data,
       oi.failure_reason, p.manual_fulfillment_type,
       v.provider_variant_id, pv.external_price_id, pv.provider
FROM order_items oi
JOIN product_variants v ON v.id = oi.variant_id
JOIN products p ON p.id = v.product_id
LEFT JOIN provider_variants pv ON pv.id = v.provider_variant_id`;

export async function lockItemsByOrder(
  db: Queryable,
  orderId: string,
): Promise<LockedOrderItem[]> {
  const result = await db.query<RawItemRow>(
    `${SELECT_ITEM}
     WHERE oi.order_id = $1
     ORDER BY oi.created_at ASC, oi.id ASC
     FOR UPDATE OF oi`,
    [orderId],
  );
  return result.rows.map(mapItem);
}

export async function findOrderIdByItem(
  db: Queryable,
  itemId: string,
): Promise<string | null> {
  const result = await db.query<{ order_id: string }>(
    `SELECT order_id FROM order_items WHERE id = $1 LIMIT 1`,
    [itemId],
  );
  return result.rows[0]?.order_id ?? null;
}

export async function lockItemById(
  db: Queryable,
  itemId: string,
): Promise<LockedOrderItem | null> {
  const result = await db.query<RawItemRow>(
    `${SELECT_ITEM}
     WHERE oi.id = $1
     FOR UPDATE OF oi`,
    [itemId],
  );
  const row = result.rows[0];
  return row ? mapItem(row) : null;
}

export async function listItemStatusesByOrder(
  db: Queryable,
  orderId: string,
): Promise<Array<{ id: string; status: ItemStatus; failureReason: string | null }>> {
  const result = await db.query<{
    id: string;
    fulfillment_status: ItemStatus;
    failure_reason: string | null;
  }>(
    `SELECT id, fulfillment_status, failure_reason
     FROM order_items WHERE order_id = $1 ORDER BY created_at ASC, id ASC`,
    [orderId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    status: row.fulfillment_status,
    failureReason: row.failure_reason,
  }));
}

/** Claim idempotente por ítem: 0 filas ⇒ ya es terminal (AC-E2). */
export async function claimItem(
  db: Queryable,
  itemId: string,
  from: ItemStatus[],
  to: ItemStatus,
): Promise<boolean> {
  const result = await db.query(
    `UPDATE order_items
     SET fulfillment_status = $3, updated_at = now()
     WHERE id = $1 AND fulfillment_status = ANY($2::text[])`,
    [itemId, from, to],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function setItemFailed(
  db: Queryable,
  itemId: string,
  reason: string,
): Promise<boolean> {
  const result = await db.query(
    `UPDATE order_items
     SET fulfillment_status = 'failed', failure_reason = $2, updated_at = now()
     WHERE id = $1 AND fulfillment_status NOT IN ('delivered', 'cancelled')`,
    [itemId, reason],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function markItemDelivered(
  db: Queryable,
  itemId: string,
  from: ItemStatus[],
): Promise<boolean> {
  const result = await db.query(
    `UPDATE order_items
     SET fulfillment_status = 'delivered', updated_at = now()
     WHERE id = $1 AND fulfillment_status = ANY($2::text[])`,
    [itemId, from],
  );
  return (result.rowCount ?? 0) > 0;
}

/** AC-E16: vuelta guardada `failed → pending` por allowlist cerrada. */
export async function resetItemForRetry(
  db: Queryable,
  itemId: string,
  allowedReasons: readonly string[],
): Promise<boolean> {
  const result = await db.query(
    `UPDATE order_items
     SET fulfillment_status = 'pending', failure_reason = NULL, updated_at = now()
     WHERE id = $1
       AND fulfillment_status = 'failed'
       AND failure_reason = ANY($2::text[])`,
    [itemId, [...allowedReasons]],
  );
  return (result.rowCount ?? 0) > 0;
}

export type ManualQueueRow = {
  orderItemId: string;
  orderId: string;
  orderCode: string;
  clientEmail: string;
  productTitle: string;
  variantName: string;
  waitingMinutes: number;
  fulfillmentStatus: ItemStatus;
};

export async function listAwaitingManualQueue(
  db: Queryable,
  limit = 100,
): Promise<ManualQueueRow[]> {
  const result = await db.query<{
    order_item_id: string;
    order_id: string;
    order_code: string;
    client_email: string;
    product_title: string;
    variant_name: string;
    waiting_minutes: number;
    fulfillment_status: ItemStatus;
  }>(
    `SELECT oi.id AS order_item_id, oi.order_id, o.public_code AS order_code,
            COALESCE(u.email::text, o.guest_email::text, '') AS client_email,
            oi.product_title, oi.variant_name,
            GREATEST(0, floor(extract(epoch FROM (now() - oi.updated_at)) / 60))::int AS waiting_minutes,
            oi.fulfillment_status
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     LEFT JOIN users u ON u.id = o.user_id
     WHERE oi.fulfillment_status = 'awaiting_manual'
     ORDER BY oi.updated_at ASC
     LIMIT $1`,
    [limit],
  );
  return result.rows.map((row) => ({
    orderItemId: row.order_item_id,
    orderId: row.order_id,
    orderCode: row.order_code,
    clientEmail: row.client_email,
    productTitle: row.product_title,
    variantName: row.variant_name,
    waitingMinutes: row.waiting_minutes,
    fulfillmentStatus: row.fulfillment_status,
  }));
}

export type FailedQueueRow = {
  orderItemId: string;
  orderId: string;
  orderCode: string;
  clientEmail: string;
  productTitle: string;
  variantName: string;
  fulfillmentType: FulfillmentType;
  failureReason: string | null;
  reservedUnits: number;
};

export async function listFailedQueue(db: Queryable, limit = 100): Promise<FailedQueueRow[]> {
  const result = await db.query<{
    order_item_id: string;
    order_id: string;
    order_code: string;
    client_email: string;
    product_title: string;
    variant_name: string;
    fulfillment_type: FulfillmentType;
    failure_reason: string | null;
    reserved_units: number;
  }>(
    `SELECT oi.id AS order_item_id, oi.order_id, o.public_code AS order_code,
            COALESCE(u.email::text, o.guest_email::text, '') AS client_email,
            oi.product_title, oi.variant_name, oi.fulfillment_type, oi.failure_reason,
            COALESCE((
              SELECT count(*)::int FROM stock_units su
              WHERE su.order_item_id = oi.id AND su.status = 'reserved'
            ), 0) AS reserved_units
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     LEFT JOIN users u ON u.id = o.user_id
     WHERE oi.fulfillment_status = 'failed'
     ORDER BY oi.updated_at ASC
     LIMIT $1`,
    [limit],
  );
  return result.rows.map((row) => ({
    orderItemId: row.order_item_id,
    orderId: row.order_id,
    orderCode: row.order_code,
    clientEmail: row.client_email,
    productTitle: row.product_title,
    variantName: row.variant_name,
    fulfillmentType: row.fulfillment_type,
    failureReason: row.failure_reason,
    reservedUnits: row.reserved_units,
  }));
}
