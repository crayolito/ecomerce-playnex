import "server-only";
import type { PoolClient } from "pg";
import type { Queryable } from "../../product-detail/lib/price-fx";
import { releaseStockForOrder } from "./stock";

export type ExpireOrderResult =
  | { expired: true; orderId: string; releasedStock: number }
  | { expired: false; reason: "not_pending" | "not_found" };

/**
 * Expira condicional: solo `pending_payment` → `expired` + libera stock.
 * No-op si ya paid/otro estado (carrera vs Pagos).
 */
export async function expireOrder(
  db: Queryable,
  orderId: string,
): Promise<ExpireOrderResult> {
  const updated = await db.query<{ id: string }>(
    `UPDATE orders
     SET status = 'expired', updated_at = now()
     WHERE id = $1 AND status = 'pending_payment'
     RETURNING id`,
    [orderId],
  );
  if (!updated.rows[0]) {
    const exists = await db.query<{ status: string }>(
      `SELECT status FROM orders WHERE id = $1`,
      [orderId],
    );
    return {
      expired: false,
      reason: exists.rows[0] ? "not_pending" : "not_found",
    };
  }
  const releasedStock = await releaseStockForOrder({ db, orderId });
  return { expired: true, orderId, releasedStock };
}

export const EXPIRE_SWEEP_LIMIT = 20;

/**
 * Sweep ≤20 jobs `checkout`/`order.expire` con SKIP LOCKED.
 */
export async function sweepExpireJobs(input: {
  db: Queryable & { connect(): Promise<PoolClient> };
  workerId: string;
  limit?: number;
  now?: Date;
}): Promise<{ claimed: number; expired: number; skipped: number }> {
  const limit = input.limit ?? EXPIRE_SWEEP_LIMIT;
  const now = input.now ?? new Date();
  const client = await input.db.connect();
  let claimed = 0;
  let expired = 0;
  let skipped = 0;
  try {
    await client.query("BEGIN");
    const jobs = await client.query<{
      id: string;
      payload: { orderId?: string };
    }>(
      `WITH picked AS (
         SELECT id
         FROM jobs
         WHERE queue = 'checkout'
           AND type = 'order.expire'
           AND status = 'pending'
           AND run_at <= $1
         ORDER BY run_at ASC, id ASC
         FOR UPDATE SKIP LOCKED
         LIMIT $2
       )
       UPDATE jobs j
       SET status = 'processing',
           locked_at = $1,
           locked_by = $3,
           attempts = attempts + 1
       FROM picked
       WHERE j.id = picked.id
       RETURNING j.id, j.payload`,
      [now.toISOString(), limit, input.workerId],
    );
    claimed = jobs.rowCount ?? jobs.rows.length;

    for (const job of jobs.rows) {
      const orderId = job.payload?.orderId;
      if (!orderId) {
        await client.query(
          `UPDATE jobs SET status = 'dead', last_error = 'missing orderId', finished_at = $2 WHERE id = $1`,
          [job.id, now.toISOString()],
        );
        skipped += 1;
        continue;
      }
      const result = await expireOrder(client, orderId);
      if (result.expired) expired += 1;
      else skipped += 1;
      await client.query(
        `UPDATE jobs SET status = 'done', finished_at = $2 WHERE id = $1`,
        [job.id, now.toISOString()],
      );
    }
    await client.query("COMMIT");
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* original */
    }
    throw err;
  } finally {
    client.release();
  }
  return { claimed, expired, skipped };
}
