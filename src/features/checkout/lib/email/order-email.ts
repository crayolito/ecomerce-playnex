import "server-only";
import { getAppUrl } from "../../../../lib/email/app-url";
import { describeError, logEvent } from "../../../../lib/log/app-log";
import type { OrderEmailSystemBlock } from "../../../../lib/email/types";
import type { Queryable } from "../../../entrega/data/db";
import { markJobDead, markJobDone, requeueJob } from "../../../entrega/data/jobs";
import type { OrderEmailEvent } from "../../../entrega/data/email-jobs";
import { issueEmailDeliveryToken } from "../order-access";
import { loadOrderEmailData } from "./order-email-data";
import type { TransactionalEmailPort } from "./transactional-email";

/**
 * Consumidor del outbox de correo de pedido (AC-EM-15/16/17/18/19).
 *
 * El productor (Entrega) encola `queue='email'` con `{ event, orderId }` en la
 * MISMA TX del cambio de estado. Este worker resuelve destinatario, plantilla,
 * variables y —solo en runtime— el token del invitado; el envío SMTP ocurre
 * fuera de toda TX. Nunca loguea token, cuerpo, destinatario ni credenciales.
 */
const QUEUE = "email";
const STUCK_AFTER_MINUTES = 5;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAME_FALLBACK = "cliente";

export const ORDER_EMAIL_TICK_LIMIT = 10;
export const ORDER_EMAIL_JOB_TYPES: readonly OrderEmailEvent[] = [
  "pedido.manual_pendiente",
  "pedido.automatico_listo",
];

export type ClaimedOrderEmailJob = {
  id: string;
  type: string;
  dedupKey: string | null;
  payload: unknown;
  attempts: number;
  maxAttempts: number;
};

export type OrderEmailSendOutcome = "sent" | "retried" | "dead" | "duplicated";

function isOrderEmailEvent(value: string): value is OrderEmailEvent {
  return (ORDER_EMAIL_JOB_TYPES as readonly string[]).includes(value);
}

type OrderEmailPayload = { event: OrderEmailEvent; orderId: string };

/** Valida el payload del productor en la frontera: nada de confiar en el shape. */
function parsePayload(payload: unknown): OrderEmailPayload | null {
  if (typeof payload !== "object" || payload === null) return null;
  const raw = payload as Record<string, unknown>;
  const orderId = typeof raw.orderId === "string" ? raw.orderId.trim() : "";
  const event = typeof raw.event === "string" ? raw.event : "";
  if (!UUID_RE.test(orderId) || !isOrderEmailEvent(event)) return null;
  return { event, orderId };
}

/**
 * Recupera jobs cuyo worker murió a mitad de envío (`processing` colgado).
 * Misma ventana que el correo de reembolso: 5 minutos.
 */
export async function recoverStuckOrderEmailJobs(
  db: Queryable,
  input: { now: Date },
): Promise<number> {
  const staleBefore = new Date(input.now.getTime() - STUCK_AFTER_MINUTES * 60_000);
  const result = await db.query(
    `UPDATE jobs
     SET status = 'pending', locked_at = NULL, locked_by = NULL
     WHERE status = 'processing'
       AND queue = $2
       AND type = ANY($3::text[])
       AND locked_at IS NOT NULL
       AND locked_at < $1`,
    [staleBefore.toISOString(), QUEUE, [...ORDER_EMAIL_JOB_TYPES]],
  );
  return result.rowCount ?? 0;
}

/** Claim único para los tipos de pedido (`SKIP LOCKED`): una pasada por tick. */
export async function claimOrderEmailJobs(
  db: Queryable,
  input: { now: Date; limit: number; workerId: string; types: readonly string[] },
): Promise<ClaimedOrderEmailJob[]> {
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
         AND type = ANY($4::text[])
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
     RETURNING j.id, j.type, j.dedup_key, j.payload, j.attempts, j.max_attempts`,
    [input.now.toISOString(), input.limit, QUEUE, [...input.types], input.workerId],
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

/**
 * URL del pedido para el correo: el registrado entra por su cuenta; el invitado
 * necesita un token opaco emitido acá (runtime). El plaintext solo vive en la
 * variable que arma la URL y nunca se persiste ni se loguea.
 */
async function resolveOrderUrl(
  db: Queryable,
  input: { orderId: string; isGuest: boolean },
): Promise<string> {
  const appUrl = getAppUrl();
  if (!input.isGuest) return `${appUrl}/cuenta/ordenes`;
  const { plaintext } = await issueEmailDeliveryToken(db, { orderId: input.orderId });
  return `${appUrl}/pedido/${plaintext}`;
}

/**
 * Envía un job de pedido: payload → datos → destinatario → URL/token →
 * variables → puerto de correo → `done`/`pending` (backoff)/`dead`.
 */
export async function sendOrderEmailJob(deps: {
  db: Queryable;
  emailPort: TransactionalEmailPort;
  job: ClaimedOrderEmailJob;
  correlationId: string;
}): Promise<OrderEmailSendOutcome> {
  const { db, emailPort, job, correlationId } = deps;

  const payload = parsePayload(job.payload);
  if (!payload) {
    await markJobDead(db, job.id, "payload invalido");
    logEvent("error", "email.job.dead", {
      correlationId,
      jobId: job.id,
      type: job.type,
      code: "payload invalido",
    });
    return "dead";
  }

  if (await alreadySent(db, job.dedupKey, job.id)) {
    await markJobDone(db, job.id);
    return "duplicated";
  }

  const data = await loadOrderEmailData(db, payload.orderId);
  if (!data) {
    await markJobDead(db, job.id, "pedido inexistente");
    logEvent("error", "email.job.dead", {
      correlationId,
      jobId: job.id,
      type: job.type,
      code: "pedido inexistente",
    });
    return "dead";
  }

  if (data.to.length === 0) {
    await markJobDead(db, job.id, "sin destinatario");
    logEvent("error", "email.job.dead", {
      correlationId,
      jobId: job.id,
      type: job.type,
      code: "sin destinatario",
    });
    return "dead";
  }

  let orderUrl: string;
  try {
    orderUrl = await resolveOrderUrl(db, {
      orderId: payload.orderId,
      isGuest: data.isGuest,
    });
  } catch (error) {
    const code = describeError(error);
    await markJobDead(db, job.id, code);
    logEvent("error", "email.job.dead", {
      correlationId,
      jobId: job.id,
      type: job.type,
      code,
    });
    return "dead";
  }

  const system: OrderEmailSystemBlock = { ...data.system, orderUrl };

  let sendError: string | null = null;
  let retryable = true;
  try {
    const sent = await emailPort.send({
      template: payload.event,
      to: data.to,
      variables: {
        fullName: data.fullName.length > 0 ? data.fullName : NAME_FALLBACK,
        orderCode: data.orderCode,
        orderTotal: data.orderTotal,
        orderUrl,
        supportUrl: data.system.supportUrl,
      },
      system,
      correlationId,
      idempotencyKey: job.dedupKey ?? `order:${payload.orderId}:${payload.event}`,
    });
    if (sent.ok) {
      await markJobDone(db, job.id);
      logEvent("info", "email.job.sent", {
        correlationId,
        jobId: job.id,
        type: job.type,
      });
      return "sent";
    }
    sendError = sent.code;
    retryable = sent.retryable;
  } catch (error) {
    sendError = describeError(error);
  }

  const exhausted = job.attempts >= job.maxAttempts;
  if (!retryable || exhausted) {
    await markJobDead(db, job.id, sendError ?? "send failed");
    logEvent("error", "email.job.dead", {
      correlationId,
      jobId: job.id,
      type: job.type,
      code: sendError ?? "send failed",
    });
    return "dead";
  }

  await requeueJob(db, job.id, {
    attempts: job.attempts,
    now: new Date(),
    error: sendError ?? "send failed",
  });
  logEvent("warn", "email.job.retry", {
    correlationId,
    jobId: job.id,
    type: job.type,
    code: sendError ?? "send failed",
  });
  return "retried";
}
