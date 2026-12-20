import "server-only";
import type { Queryable } from "../../product-detail/lib/price-fx";

/**
 * Encola el job `checkout/order.expire` en la misma TX del pedido. Fuente única
 * del dedup_key y del payload para storefront y alta manual.
 */
export async function enqueueOrderExpireJob(
  db: Queryable,
  input: { orderId: string; expiresAt: Date },
): Promise<void> {
  await db.query(
    `INSERT INTO jobs (queue, type, payload, run_at, dedup_key)
     VALUES ('checkout', 'order.expire', $1::jsonb, $2, $3)`,
    [
      JSON.stringify({ orderId: input.orderId }),
      input.expiresAt.toISOString(),
      `order.expire:${input.orderId}`,
    ],
  );
}
