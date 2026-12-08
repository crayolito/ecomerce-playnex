import "server-only";
import type { PoolClient } from "pg";
import type { AssessmentFailureCode } from "./assess-order";
import {
  AssessmentRetryError,
  markAssessmentFailed,
  processOrderPaid,
} from "./process-order-paid";
import { processDelayRelease } from "./process-delay";
import { purgeOperationalData, type PurgeResult } from "../data/purge";
import type { Queryable } from "../../product-detail/lib/price-fx";

/** Namespace del advisory lock, distinto del tick de Pagos (ese no toma lock). */
export const FRAUD_TICK_LOCK_KEY = 4242001;
export const FRAUD_TICK_LIMIT = 20;
/** Paquete acotado: el tick no corre más de este presupuesto. */
const TICK_BUDGET_MS = 30_000;

type ClaimedJob = {
  id: string;
  queue: string;
  type: string;
  payload: { orderId?: string; paymentId?: string | null };
  attempts: number;
  max_attempts: number;
};

export type FraudTickResult = {
  locked: boolean;
  claimed: number;
  assessed: number;
  released: number;
  delayed: number;
  retried: number;
  failed: number;
  purged: PurgeResult | null;
  timedOut: boolean;
};

type TickDb = Queryable & { connect(): Promise<PoolClient> };

/**
 * Tick dedicado del antifraude (AC-TCK1/TCK2):
 * advisory lock propio → claim SKIP LOCKED de `post_payment/order.paid` y
 * `fraud/fraud.delay` → procesa cada job en su propia TX → purga operativa.
 * NO consume `fulfillment` ni toca el tick de Pagos.
 * Un fallo de evaluación reintenta con backoff; al agotar intentos queda
 * `assessment_failed` (retención, nunca release por default).
 */
export async function runFraudTick(input: {
  db: TickDb;
  workerId: string;
  limit?: number;
  now?: Date;
  purgeDays?: number | null;
}): Promise<FraudTickResult> {
  const now = input.now ?? new Date();
  const limit = input.limit ?? FRAUD_TICK_LIMIT;
  const result: FraudTickResult = {
    locked: false,
    claimed: 0,
    assessed: 0,
    released: 0,
    delayed: 0,
    retried: 0,
    failed: 0,
    purged: null,
    timedOut: false,
  };

  const client = await input.db.connect();
  const startedAt = Date.now();
  try {
    const lock = await client.query<{ got: boolean }>(
      `SELECT pg_try_advisory_lock($1) AS got`,
      [FRAUD_TICK_LOCK_KEY],
    );
    if (!lock.rows[0]?.got) return result;
    result.locked = true;

    const jobs = await claimJobs(client, { now, limit, workerId: input.workerId });
    result.claimed = jobs.length;

    for (const job of jobs) {
      if (Date.now() - startedAt > TICK_BUDGET_MS) {
        result.timedOut = true;
        await requeue(client, job, now, "tick budget agotado");
        result.retried += 1;
        continue;
      }
      await runJob(client, job, { now, result });
    }

    result.purged = await purgeOperationalData(client, {
      retentionDays: input.purgeDays ?? null,
    });
    return result;
  } finally {
    try {
      await client.query(`SELECT pg_advisory_unlock($1)`, [FRAUD_TICK_LOCK_KEY]);
    } catch {
      /* el lock muere con la sesión */
    }
    client.release();
  }
}

async function claimJobs(
  client: PoolClient,
  input: { now: Date; limit: number; workerId: string },
): Promise<ClaimedJob[]> {
  await client.query("BEGIN");
  try {
    const claimed = await client.query<ClaimedJob>(
      `WITH picked AS (
         SELECT id
         FROM jobs
         WHERE status = 'pending'
           AND run_at <= $1
           AND (
             (queue = 'post_payment' AND type = 'order.paid')
             OR (queue = 'fraud' AND type = 'fraud.delay')
           )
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
       RETURNING j.id, j.queue, j.type, j.payload, j.attempts, j.max_attempts`,
      [input.now.toISOString(), input.limit, input.workerId],
    );
    await client.query("COMMIT");
    return claimed.rows;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* original manda */
    }
    throw err;
  }
}

async function runJob(
  client: PoolClient,
  job: ClaimedJob,
  ctx: { now: Date; result: FraudTickResult },
): Promise<void> {
  const orderId = job.payload?.orderId;
  if (!orderId) {
    await client.query(
      `UPDATE jobs SET status = 'dead', last_error = 'payload sin orderId', finished_at = $2 WHERE id = $1`,
      [job.id, ctx.now.toISOString()],
    );
    ctx.result.failed += 1;
    return;
  }
  const paymentId = job.payload?.paymentId ?? null;

  await client.query("BEGIN");
  try {
    if (job.type === "order.paid") {
      const out = await processOrderPaid(client, {
        orderId,
        paymentId,
        now: ctx.now,
      });
      if (out.status === "assessed") {
        ctx.result.assessed += 1;
        if (out.released) ctx.result.released += 1;
        if (out.delayed) ctx.result.delayed += 1;
      }
      await client.query(
        `UPDATE jobs SET status = 'done', finished_at = $2, last_error = NULL WHERE id = $1`,
        [job.id, ctx.now.toISOString()],
      );
    } else {
      const out = await processDelayRelease(client, {
        orderId,
        paymentId,
        now: ctx.now,
      });
      if (out.status === "released") ctx.result.released += 1;
      await client.query(
        `UPDATE jobs SET status = 'done', finished_at = $2, last_error = NULL WHERE id = $1`,
        [job.id, ctx.now.toISOString()],
      );
    }
    await client.query("COMMIT");
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* original manda */
    }
    const message = err instanceof Error ? err.message : String(err);
    const exhausted = job.attempts >= job.max_attempts;

    if (job.type === "order.paid" && err instanceof AssessmentRetryError && exhausted) {
      await failClosed(client, job, orderId, paymentId, err.code, message, ctx);
      return;
    }
    if (exhausted) {
      await client.query(
        `UPDATE jobs SET status = 'dead', last_error = $2, finished_at = $3 WHERE id = $1`,
        [job.id, message, ctx.now.toISOString()],
      );
      ctx.result.failed += 1;
      return;
    }
    await requeue(client, job, ctx.now, message);
    ctx.result.retried += 1;
  }
}

/** Agotados los reintentos de evaluación: retención + alerta, jamás release. */
async function failClosed(
  client: PoolClient,
  job: ClaimedJob,
  orderId: string,
  paymentId: string | null,
  code: AssessmentFailureCode,
  message: string,
  ctx: { now: Date; result: FraudTickResult },
): Promise<void> {
  await client.query("BEGIN");
  try {
    await markAssessmentFailed(client, {
      orderId,
      paymentId,
      code,
    });
    await client.query(
      `UPDATE jobs SET status = 'done', last_error = $2, finished_at = $3 WHERE id = $1`,
      [job.id, message, ctx.now.toISOString()],
    );
    await client.query("COMMIT");
    ctx.result.failed += 1;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* original manda */
    }
    throw err;
  }
}

async function requeue(
  client: PoolClient,
  job: ClaimedJob,
  now: Date,
  error: string,
): Promise<void> {
  const delayMs = Math.min(job.attempts * 30_000, 10 * 60_000);
  await client.query(
    `UPDATE jobs
     SET status = 'pending',
         locked_at = NULL,
         locked_by = NULL,
         run_at = $2::timestamptz,
         last_error = $3
     WHERE id = $1`,
    [job.id, new Date(now.getTime() + delayMs).toISOString(), error],
  );
}
