import "server-only";
import { newCorrelationId } from "../../../../lib/errors/correlation";
import { describeError, logEvent } from "../../../../lib/log/app-log";
import type { Queryable } from "../../../entrega/data/db";
import { markJobDead } from "../../../entrega/data/jobs";
import { purgeExpiredOrderAccessTokens } from "../order-access";
import {
  sendOrderEmailJob,
} from "./order-email";
import { sendPaymentConfigAlertEmailJob } from "./payment-config-alert-email";
import { sendRefundStateEmailJob } from "./refund-state-email";
import type { TransactionalEmailPort } from "./transactional-email";

/**
 * Dispatcher del outbox de correo (AC-EM-21). El tick ya no asume un solo
 * `type`: reclama un lote único de la cola `email` y despacha cada job al
 * handler de su tipo. Reembolso, los dos eventos de pedido y el aviso de
 * seguridad de pagos comparten lock, claim y presupuesto; un tipo que ningún handler conoce muere con razón
 * explícita en vez de reintentarse para siempre.
 *
 * El envío SMTP ocurre fuera de toda TX (misma regla que el refund): acá solo
 * se mueven filas de `jobs`.
 */

const QUEUE = "email";
const STUCK_AFTER_MINUTES = 5;
const PURGE_TOKEN_LIMIT = 200;

export const EMAIL_TICK_LIMIT = 10;

/** Tipos con handler propio. Si un worker agrega un tipo, esta lista lo delata. */
export const EMAIL_TICK_JOB_TYPES = [
  "pagos.refund_state",
  "pedido.manual_pendiente",
  "pedido.automatico_listo",
  "seguridad.payment_config_changed",
] as const;

export type EmailTickJobType = (typeof EMAIL_TICK_JOB_TYPES)[number];

export type EmailTickResult = {
  claimed: number;
  sent: number;
  duplicated: number;
  retried: number;
  dead: number;
  recovered: number;
  correlationId: string;
};

export type ClaimedEmailJob = {
  id: string;
  type: string;
  dedupKey: string | null;
  payload: unknown;
  attempts: number;
  maxAttempts: number;
};

function isKnownType(type: string): type is EmailTickJobType {
  return (EMAIL_TICK_JOB_TYPES as readonly string[]).includes(type);
}

/** Descarta jobs cuyo worker murió a mitad de envío, sin distinguir el tipo. */
async function recoverStuckEmailJobs(
  db: Queryable,
  staleBefore: Date,
): Promise<number> {
  const result = await db.query(
    `UPDATE jobs
     SET status = 'pending', locked_at = NULL, locked_by = NULL
     WHERE status = 'processing'
       AND queue = $2
       AND locked_at IS NOT NULL
       AND locked_at < $1`,
    [staleBefore.toISOString(), QUEUE],
  );
  return result.rowCount ?? 0;
}

/**
 * Claim único de la cola `email` (`SKIP LOCKED`). No filtra por tipo a
 * propósito: un job con un `type` que ningún handler conoce también se reclama
 * para poder marcarlo `dead` con razón (AC-EM-21).
 */
async function claimEmailJobs(
  db: Queryable,
  input: { now: Date; limit: number; workerId: string },
): Promise<ClaimedEmailJob[]> {
  const result = await db.query<{
    id: string;
    type: string;
    dedup_key: string | null;
    payload: unknown;
    attempts: number;
    max_attempts: number;
  }>(
    `WITH picked AS (
       SELECT id
       FROM jobs
       WHERE status = 'pending'
         AND run_at <= $1
         AND queue = $3
       ORDER BY run_at ASC, id ASC
       FOR UPDATE SKIP LOCKED
       LIMIT $2
     )
     UPDATE jobs j
     SET status = 'processing',
         locked_at = $1,
         locked_by = $4,
         attempts = j.attempts + 1
     FROM picked
     WHERE j.id = picked.id
     RETURNING j.id, j.type, j.dedup_key, j.payload, j.attempts, j.max_attempts`,
    [input.now.toISOString(), input.limit, QUEUE, input.workerId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    type: row.type,
    dedupKey: row.dedup_key,
    payload: row.payload,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
  }));
}

/**
 * Limpieza acotada de tokens de correo vencidos. No es crítica: si falla, se
 * loguea y el tick sigue con el trabajo real.
 */
async function purgeExpiredTokens(db: Queryable, now: Date, correlationId: string): Promise<void> {
  try {
    await purgeExpiredOrderAccessTokens(db, { now, limit: PURGE_TOKEN_LIMIT });
  } catch (error) {
    logEvent("error", "email.token.purge_failed", {
      correlationId,
      error: describeError(error),
    });
  }
}

/**
 * Un tick del outbox: purga → recover → claim único → despacho por `type`.
 * Reusa los handlers ya probados de cada evento; acá no vive lógica de correo.
 */
export async function runEmailTick(input: {
  db: Queryable;
  emailPort: TransactionalEmailPort;
  workerId: string;
  limit?: number;
  now?: Date;
}): Promise<EmailTickResult> {
  const now = input.now ?? new Date();
  const limit = input.limit ?? EMAIL_TICK_LIMIT;
  const correlationId = newCorrelationId();
  const result: EmailTickResult = {
    claimed: 0,
    sent: 0,
    duplicated: 0,
    retried: 0,
    dead: 0,
    recovered: 0,
    correlationId,
  };

  await purgeExpiredTokens(input.db, now, correlationId);

  const staleBefore = new Date(now.getTime() - STUCK_AFTER_MINUTES * 60_000);
  result.recovered = await recoverStuckEmailJobs(input.db, staleBefore);

  const jobs = await claimEmailJobs(input.db, {
    now,
    limit,
    workerId: input.workerId,
  });
  result.claimed = jobs.length;

  for (const job of jobs) {
    if (!isKnownType(job.type)) {
      await markJobDead(input.db, job.id, "tipo desconocido");
      logEvent("error", "email.job.dead", {
        correlationId,
        jobId: job.id,
        type: job.type,
        code: "tipo desconocido",
      });
      result.dead += 1;
      continue;
    }

    const outcome =
      job.type === "pagos.refund_state"
        ? await sendRefundStateEmailJob({
            db: input.db,
            emailPort: input.emailPort,
            job: {
              id: job.id,
              dedupKey: job.dedupKey,
              payload: job.payload,
              attempts: job.attempts,
              maxAttempts: job.maxAttempts,
            },
            correlationId,
            now,
          })
        : job.type === "seguridad.payment_config_changed"
          ? await sendPaymentConfigAlertEmailJob({
              db: input.db,
              emailPort: input.emailPort,
              job: {
                id: job.id,
                dedupKey: job.dedupKey,
                payload: job.payload,
                attempts: job.attempts,
                maxAttempts: job.maxAttempts,
              },
              correlationId,
              now,
            })
          : await sendOrderEmailJob({
              db: input.db,
              emailPort: input.emailPort,
              job,
              correlationId,
            });

    result[outcome] += 1;
  }

  return result;
}
