import type { DeliverySource } from "../domain/types";
import type { Queryable } from "./db";

const PG_UNIQUE_VIOLATION = "23505";

export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === PG_UNIQUE_VIOLATION
  );
}

export async function insertDeliveredDelivery(
  db: Queryable,
  input: {
    orderItemId: string;
    source: DeliverySource;
    contentEnc: Buffer;
    deliveredBy: string | null;
  },
): Promise<string> {
  const result = await db.query<{ id: string }>(
    `INSERT INTO deliveries (order_item_id, source, status, content_enc, delivered_by, delivered_at)
     VALUES ($1, $2, 'delivered', $3, $4, now())
     RETURNING id`,
    [input.orderItemId, input.source, input.contentEnc, input.deliveredBy],
  );
  return result.rows[0].id;
}

export async function findDeliveredDelivery(
  db: Queryable,
  orderItemId: string,
): Promise<{ id: string; contentEnc: Buffer; deliveredAt: Date } | null> {
  const result = await db.query<{
    id: string;
    content_enc: Buffer | null;
    delivered_at: Date | null;
  }>(
    `SELECT id, content_enc, delivered_at
     FROM deliveries
     WHERE order_item_id = $1 AND status = 'delivered'
     LIMIT 1`,
    [orderItemId],
  );
  const row = result.rows[0];
  if (!row || !row.content_enc || !row.delivered_at) return null;
  return { id: row.id, contentEnc: row.content_enc, deliveredAt: row.delivered_at };
}

export async function listDeliveriesForItems(
  db: Queryable,
  orderItemIds: string[],
): Promise<
  Array<{ orderItemId: string; id: string; contentEnc: Buffer; deliveredAt: Date }>
> {
  if (orderItemIds.length === 0) return [];
  const result = await db.query<{
    order_item_id: string;
    id: string;
    content_enc: Buffer | null;
    delivered_at: Date | null;
  }>(
    `SELECT order_item_id, id, content_enc, delivered_at
     FROM deliveries
     WHERE order_item_id = ANY($1::uuid[]) AND status = 'delivered'`,
    [orderItemIds],
  );
  return result.rows
    .filter((row) => row.content_enc !== null && row.delivered_at !== null)
    .map((row) => ({
      orderItemId: row.order_item_id,
      id: row.id,
      contentEnc: row.content_enc as Buffer,
      deliveredAt: row.delivered_at as Date,
    }));
}
