import type { Queryable } from "./db";

export type LockedProviderOrder = {
  id: string;
  orderItemId: string;
  status: "pending" | "processing" | "completed" | "failed" | "unknown" | "requires_action";
  idempotencyKey: string;
};

/**
 * A-2: el `provider` del intent se resuelve desde `provider_variants` (join por
 * `product_variants.provider_variant_id`). Nunca un literal ni un default: si el
 * vínculo no resuelve no se inserta nada (el caller falla tipado).
 */
export async function insertProviderIntent(
  db: Queryable,
  input: { orderItemId: string; variantId: string; idempotencyKey: string },
): Promise<boolean> {
  // `next_retry_at` nace listo: sin el kick, el intent igual queda reclamable
  // por el tick periódico (AC-OPS44). `NULL` = invisible para `claimDueForRetry`.
  const result = await db.query(
    `INSERT INTO provider_orders (order_item_id, provider, idempotency_key, status, next_retry_at)
     SELECT $1, pv.provider, $2, 'pending', now()
     FROM product_variants v
     JOIN provider_variants pv ON pv.id = v.provider_variant_id
     WHERE v.id = $3
     ON CONFLICT DO NOTHING`,
    [input.orderItemId, input.idempotencyKey, input.variantId],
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
         last_error = NULL,
         next_retry_at = NULL,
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
     SET status = 'failed', last_error = $2, next_retry_at = NULL, updated_at = now()
     WHERE id = $1`,
    [providerOrderId, message],
  );
}

export async function markProviderOrderAttention(
  db: Queryable,
  providerOrderId: string,
  input: {
    status: "failed" | "requires_action";
    lastError: string;
    externalOrderId?: string | null;
  },
): Promise<void> {
  await db.query(
    `UPDATE provider_orders
     SET status = $2,
         last_error = $3,
         external_order_id = COALESCE($4, external_order_id),
         next_retry_at = NULL,
         updated_at = now()
     WHERE id = $1`,
    [providerOrderId, input.status, input.lastError, input.externalOrderId ?? null],
  );
}
