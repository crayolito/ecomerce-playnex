import type { Queryable } from "./db";

export type ClaimedReleaseJob = {
  id: string;
  payload: {
    orderId?: string;
    paymentId?: string | null;
    releasedAt?: string;
    via?: string;
  };
  attempts: number;
  maxAttempts: number;
};

export async function recoverStuckReleaseJobs(
  db: Queryable,
  staleBefore: Date,
): Promise<number> {
  const result = await db.query(
    `UPDATE jobs
     SET status = 'pending', locked_at = NULL, locked_by = NULL
     WHERE status = 'processing'
       AND queue = 'fulfillment'
       AND type = 'order.release'
       AND locked_at IS NOT NULL
       AND locked_at < $1`,
    [staleBefore.toISOString()],
  );
  return result.rowCount ?? 0;
}

export async function claimReleaseJobs(
  db: Queryable,
  input: { now: Date; limit: number; workerId: string },
): Promise<ClaimedReleaseJob[]> {
  const result = await db.query<{
    id: string;
    payload: ClaimedReleaseJob["payload"];
    attempts: number;
    max_attempts: number;
  }>(
    `WITH picked AS (
       SELECT id
       FROM jobs
       WHERE status = 'pending'
         AND run_at <= $1
         AND queue = 'fulfillment'
         AND type = 'order.release'
       ORDER BY run_at ASC, id ASC
       FOR UPDATE SKIP LOCKED
       LIMIT $2
     )
     UPDATE jobs j
     SET status = 'processing',
         locked_at = $1,
         locked_by = $3,
         attempts = j.attempts + 1
     FROM picked
     WHERE j.id = picked.id
     RETURNING j.id, j.payload, j.attempts, j.max_attempts`,
    [input.now.toISOString(), input.limit, input.workerId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    payload: row.payload ?? {},
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
  }));
}

export async function markJobDone(db: Queryable, jobId: string): Promise<void> {
  await db.query(
    `UPDATE jobs
     SET status = 'done', finished_at = now(), last_error = NULL,
         locked_at = NULL, locked_by = NULL
     WHERE id = $1`,
    [jobId],
  );
}

export async function markJobDead(
  db: Queryable,
  jobId: string,
  error: string,
): Promise<void> {
  await db.query(
    `UPDATE jobs
     SET status = 'dead', finished_at = now(), last_error = $2,
         locked_at = NULL, locked_by = NULL
     WHERE id = $1`,
    [jobId, error],
  );
}

export async function requeueJob(
  db: Queryable,
  jobId: string,
  input: { attempts: number; now: Date; error: string },
): Promise<Date> {
  const delayMs = Math.min(input.attempts * 30_000, 10 * 60_000);
  const runAt = new Date(input.now.getTime() + delayMs);
  await db.query(
    `UPDATE jobs
     SET status = 'pending', locked_at = NULL, locked_by = NULL,
         run_at = $2::timestamptz, last_error = $3
     WHERE id = $1`,
    [jobId, runAt.toISOString(), input.error],
  );
  return runAt;
}

/** Re-encola `order.release` desde la acción admin (AC-E16), sin `enqueueFraudJob`. */
export async function insertReleaseJob(
  db: Queryable,
  input: { orderId: string; now: Date },
): Promise<boolean> {
  const result = await db.query(
    `INSERT INTO jobs (queue, type, payload, run_at, dedup_key)
     VALUES (
       'fulfillment',
       'order.release',
       jsonb_build_object(
         'orderId', $1::text,
         'paymentId', NULL,
         'releasedAt', $2::text,
         'via', 'normal'
       ),
       $3::timestamptz,
       'order.release:' || $1::text
     )
     ON CONFLICT DO NOTHING`,
    [input.orderId, input.now.toISOString(), input.now.toISOString()],
  );
  return (result.rowCount ?? 0) > 0;
}
