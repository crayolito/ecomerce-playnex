import type { Queryable } from "./db";

export type LockedProviderOrder = {
  id: string;
  orderItemId: string;
  status: "pending" | "processing" | "completed" | "failed" | "unknown";
  idempotencyKey: string;
};

export async function insertProviderIntent(
  db: Queryable,
  input: { orderItemId: string; idempotencyKey: string },
): Promise<boolean> {
  const result = await db.query(
    `INSERT INTO provider_orders (order_item_id, provider, idempotency_key, status)
     VALUES ($1, 'vemper', $2, 'pending')
     ON CONFLICT DO NOTHING`,
    [input.orderItemId, input.idempotencyKey],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function lockProviderOrderById(
  db: Queryable,
  providerOrderId: string,
): Promise<LockedProviderOrder | null> {
  const result = await db.query<{
    id: string;
    order_item_id: string;
    status: LockedProviderOrder["status"];
    idempotency_key: string;
  }>(
    `SELECT id, order_item_id, status, idempotency_key
     FROM provider_orders
     WHERE id = $1
     FOR UPDATE`,
    [providerOrderId],
  );
  const row = result.rows[0];
  return row
    ? {
        id: row.id,
        orderItemId: row.order_item_id,
        status: row.status,
        idempotencyKey: row.idempotency_key,
      }
    : null;
}

export async function markProviderOrderCompleted(
  db: Queryable,
  providerOrderId: string,
  input: { externalOrderId: string | null; costTotalUsd: string | null },
): Promise<void> {
  await db.query(
    `UPDATE provider_orders
     SET status = 'completed',
         external_order_id = COALESCE($2, external_order_id),
         cost_total_usd = COALESCE($3::numeric, cost_total_usd),
         updated_at = now()
     WHERE id = $1`,
    [providerOrderId, input.externalOrderId, input.costTotalUsd],
  );
}

export async function markProviderOrderFailed(
  db: Queryable,
  providerOrderId: string,
  message: string,
): Promise<void> {
  await db.query(
    `UPDATE provider_orders
     SET status = 'failed', last_error = $2, updated_at = now()
     WHERE id = $1`,
    [providerOrderId, message],
  );
}
