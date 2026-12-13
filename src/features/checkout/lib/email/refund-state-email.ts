import "server-only";
import { newCorrelationId } from "../../../../lib/errors/correlation";
import type { Queryable } from "../../../entrega/data/db";
import {
  markJobDead,
  markJobDone,
  requeueJob,
} from "../../../entrega/data/jobs";
import type { TransactionalEmailPort } from "./transactional-email";

/**
 * Consumidor del outbox de correo de reembolso (AC-RE-1…4).
 *
 * El productor (`enqueueRefundStateJob`, Pagos) encola `queue='email'`,
 * `type='pagos.refund_state'` en la MISMA TX de la decisión. Este worker NO
 * toca `refunds`: solo mueve el job a `done|pending|dead`, así que una falla de
 * correo nunca revierte el estado del reembolso (AC-RE-4).
 *
 * No abre transacción propia: cada `UPDATE` del job es atómico y el envío SMTP
 * ocurre fuera de toda TX (nunca se retiene una conexión de BD esperando red).
 */

const QUEUE = "email";
const TYPE = "pagos.refund_state";
const TEMPLATE = "pagos.refund_state";
const STUCK_AFTER_MINUTES = 5;
export const REFUND_EMAIL_TICK_LIMIT = 10;

/** Los cuatro estados del reembolso (`RefundNotificationStatus` de Pagos). */
export type RefundJobStatus = "requested" | "approved" | "done" | "rejected";

/** Traducción a texto de usuario: el motivo interno de rechazo nunca viaja. */
const STATUS_LABEL: Record<RefundJobStatus, "solicitado" | "aprobado" | "completado" | "rechazado"> = {
  requested: "solicitado",
  approved: "aprobado",
  done: "completado",
  rejected: "rechazado",
};

type RefundEmailPayload = {
  template: string;
  to: string;
  refundId: string;
  status: RefundJobStatus;
  /** `orders.public_code`. Opcional: los jobs viejos no lo traen. */
  orderCode?: string;
};

export type ClaimedRefundEmailJob = {
  id: string;
  dedupKey: string | null;
  payload: unknown;
  attempts: number;
  maxAttempts: number;
};

export type RefundEmailSendOutcome = "sent" | "retried" | "dead" | "duplicated";

export type RefundEmailTickResult = {
  claimed: number;
  sent: number;
  /** Job cuyo `dedup_key` ya está `done`: no se reenvía (AC-RE-1). */
  duplicated: number;
  retried: number;
  dead: number;
  recovered: number;
  correlationId: string;
};

function safeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 300);
}

/** Descarta jobs cuyo worker murió a mitad de envío (`processing` colgado). */
export async function recoverStuckRefundEmailJobs(
  db: Queryable,
  staleBefore: Date,
): Promise<number> {
  const result = await db.query(
    `UPDATE jobs
     SET status = 'pending', locked_at = NULL, locked_by = NULL
     WHERE status = 'processing'
       AND queue = $2
       AND type = $3
       AND locked_at IS NOT NULL
       AND locked_at < $1`,
    [staleBefore.toISOString(), QUEUE, TYPE],
  );
  return result.rowCount ?? 0;
}

export async function claimRefundEmailJobs(
  db: Queryable,
  input: { now: Date; limit: number; workerId: string },
): Promise<ClaimedRefundEmailJob[]> {
  const result = await db.query<{
    id: string;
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
         AND type = $4
       ORDER BY run_at ASC, id ASC
       FOR UPDATE SKIP LOCKED
       LIMIT $2
     )
     UPDATE jobs j
     SET status = 'processing',
         locked_at = $1,
         locked_by = $5,
         attempts = j.attempts + 1
     FROM picked
     WHERE j.id = picked.id
     RETURNING j.id, j.dedup_key, j.payload, j.attempts, j.max_attempts`,
    [input.now.toISOString(), input.limit, QUEUE, TYPE, input.workerId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    dedupKey: row.dedup_key,
    payload: row.payload,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
  }));
}

/** Valida el payload del productor en la frontera: nada de confiar en el shape. */
function parsePayload(payload: unknown): RefundEmailPayload | null {
  if (typeof payload !== "object" || payload === null) return null;
  const raw = payload as Record<string, unknown>;
  const to = typeof raw.to === "string" ? raw.to.trim() : "";
  const refundId = typeof raw.refundId === "string" ? raw.refundId.trim() : "";
  const status = raw.status;
  if (!to.includes("@") || to.length > 320 || !refundId) return null;
  if (typeof status !== "string" || !(status in STATUS_LABEL)) return null;
  if (raw.template !== TEMPLATE) return null;
  const orderCodeRaw = typeof raw.orderCode === "string" ? raw.orderCode.trim() : "";
  const orderCode = orderCodeRaw.length > 0 && orderCodeRaw.length <= 40 ? orderCodeRaw : undefined;
  return { template: TEMPLATE, to, refundId, status: status as RefundJobStatus, ...(orderCode ? { orderCode } : {}) };
}

/** ¿Ese `dedup_key` ya se envió? `uq_jobs_dedup` solo cubre pending/processing. */
async function alreadySent(
  db: Queryable,
  dedupKey: string | null,
  jobId: string,
): Promise<boolean> {
  if (!dedupKey) return false;
  const result = await db.query(
    `SELECT 1 FROM jobs
     WHERE dedup_key = $1 AND status = 'done' AND id <> $2
     LIMIT 1`,
    [dedupKey, jobId],
  );
  return (result.rowCount ?? 0) > 0;
}

function alertDead(job: ClaimedRefundEmailJob, error: string, correlationId: string): void {
  console.error(
    JSON.stringify({
      type: "email.refund_state.dead",
      correlationId,
      jobId: job.id,
      error,
    }),
  );
}

/**
 * Envía un job de reembolso ya reclamado: payload → puerto → `done` /
 * `pending` (backoff) / `dead`. Lo comparte el dispatcher `email-tick` (U-18);
 * `runRefundEmailTick` lo conserva para el worker aislado del refund.
 */
export async function sendRefundStateEmailJob(deps: {
  db: Queryable;
  emailPort: TransactionalEmailPort;
  job: ClaimedRefundEmailJob;
  correlationId: string;
  now: Date;
}): Promise<RefundEmailSendOutcome> {
  const { db, emailPort, job, correlationId, now } = deps;

  const payload = parsePayload(job.payload);
  if (!payload) {
    await markJobDead(db, job.id, "payload invalido");
    alertDead(job, "payload invalido", correlationId);
    return "dead";
  }

  if (await alreadySent(db, job.dedupKey, job.id)) {
    await markJobDone(db, job.id);
    return "duplicated";
  }

  let sendError: string | null = null;
  let retryable = true;
  try {
    const sent = await emailPort.send({
      template: TEMPLATE,
      to: payload.to,
      variables: {
        status: STATUS_LABEL[payload.status],
        ...(payload.orderCode ? { orderCode: payload.orderCode } : {}),
      },
      correlationId,
      idempotencyKey: job.dedupKey ?? `refund:${payload.refundId}:${payload.status}`,
    });
    if (sent.ok) {
      await markJobDone(db, job.id);
      return "sent";
    }
    sendError = sent.code;
    retryable = sent.retryable;
  } catch (error) {
    sendError = safeError(error);
  }

  const exhausted = job.attempts >= job.maxAttempts;
  if (!retryable || exhausted) {
    await markJobDead(db, job.id, sendError ?? "send failed");
    alertDead(job, sendError ?? "send failed", correlationId);
    return "dead";
  }
  await requeueJob(db, job.id, {
    attempts: job.attempts,
    now,
    error: sendError ?? "send failed",
  });
  return "retried";
}

/**
 * Tick del correo de reembolso: recupera colgados → reclama ≤N jobs
 * `SKIP LOCKED` → envía por el puerto → `done` / `pending` (backoff) / `dead`.
 */
export async function runRefundEmailTick(input: {
  db: Queryable;
  emailPort: TransactionalEmailPort;
  workerId: string;
  limit?: number;
  now?: Date;
}): Promise<RefundEmailTickResult> {
  const now = input.now ?? new Date();
  const limit = input.limit ?? REFUND_EMAIL_TICK_LIMIT;
  const correlationId = newCorrelationId();
  const result: RefundEmailTickResult = {
    claimed: 0,
    sent: 0,
    duplicated: 0,
    retried: 0,
    dead: 0,
    recovered: 0,
    correlationId,
  };

  result.recovered = await recoverStuckRefundEmailJobs(
    input.db,
    new Date(now.getTime() - STUCK_AFTER_MINUTES * 60_000),
  );

  const jobs = await claimRefundEmailJobs(input.db, {
    now,
    limit,
    workerId: input.workerId,
  });
  result.claimed = jobs.length;

  for (const job of jobs) {
    const outcome = await sendRefundStateEmailJob({
      db: input.db,
      emailPort: input.emailPort,
      job,
      correlationId,
      now,
    });
    result[outcome] += 1;
  }

  return result;
}
