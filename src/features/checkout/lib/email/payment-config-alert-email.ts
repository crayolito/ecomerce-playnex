import "server-only";
import { getAppUrl } from "../../../../lib/email/app-url";
import {
  buildPaymentConfigAlertVariables,
  PAYMENT_CONFIG_ALERT_TYPE,
  paymentConfigAlertPayloadSchema,
} from "../../../../lib/email/payment-config-alert-contract";
import { describeError, logEvent } from "../../../../lib/log/app-log";
import type { Queryable } from "../../../entrega/data/db";
import { markJobDead, markJobDone, requeueJob } from "../../../entrega/data/jobs";
import type { TransactionalEmailPort } from "./transactional-email";

/**
 * Consumidor del outbox de correo para cambios de configuración de pagos
 * (AC-PC-13/AC-PC-14). El productor encola `queue='email'`,
 * `type='seguridad.payment_config_changed'` en la MISMA TX del cambio y del
 * audit. Este worker solo valida el payload, resuelve destinatario/actor y
 * envía; nunca toca credenciales, QR ni el audit. Un fallo SMTP no revierte la
 * mutación y deja el job reintentable/dead según el patrón del outbox.
 */

const TEMPLATE = "seguridad.payment_config_changed";
const NAME_FALLBACK = "Administrador";
const ACTOR_LABEL_MAX = 200;
const SUPPORT_EMAIL_MAX = 320;

export type ClaimedPaymentConfigAlertJob = {
  id: string;
  dedupKey: string | null;
  payload: unknown;
  attempts: number;
  maxAttempts: number;
};

export type PaymentConfigAlertSendOutcome =
  | "sent"
  | "retried"
  | "dead"
  | "duplicated";

function dead(
  job: ClaimedPaymentConfigAlertJob,
  code: string,
  correlationId: string,
): PaymentConfigAlertSendOutcome {
  logEvent("error", "email.job.dead", {
    correlationId,
    jobId: job.id,
    type: PAYMENT_CONFIG_ALERT_TYPE,
    code,
  });
  return "dead";
}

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

async function readSupportEmail(db: Queryable): Promise<string | null> {
  const result = await db.query<{ support_email: string | null }>(
    `SELECT support_email::text AS support_email
       FROM store_settings WHERE id = true LIMIT 1`,
  );
  const value = result.rows[0]?.support_email?.trim() ?? "";
  if (value.length === 0 || value.length > SUPPORT_EMAIL_MAX || !value.includes("@")) {
    return null;
  }
  return value;
}

async function readActorLabel(db: Queryable, actorUserId: string): Promise<string> {
  const result = await db.query<{ email: string; full_name: string | null }>(
    `SELECT email, full_name FROM users WHERE id::text = $1 LIMIT 1`,
    [actorUserId],
  );
  const row = result.rows[0];
  if (!row) return NAME_FALLBACK;
  const fullName = row.full_name?.trim() ?? "";
  const label = fullName.length > 0 ? fullName : row.email.trim();
  if (label.length === 0) return NAME_FALLBACK;
  return label.slice(0, ACTOR_LABEL_MAX);
}

/**
 * Envía un job de aviso de cambios de pagos ya reclamado por `email-tick`.
 * Payload inválido o destinatario ausente → `dead`; fallo SMTP retryable →
 * `pending` con backoff; éxito → `done`. `attempts` lo administra el tick.
 */
export async function sendPaymentConfigAlertEmailJob(deps: {
  db: Queryable;
  emailPort: TransactionalEmailPort;
  job: ClaimedPaymentConfigAlertJob;
  correlationId: string;
  now: Date;
}): Promise<PaymentConfigAlertSendOutcome> {
  const { db, emailPort, job, correlationId, now } = deps;

  const parsed = paymentConfigAlertPayloadSchema.safeParse(job.payload);
  if (!parsed.success) {
    await markJobDead(db, job.id, "payload invalido");
    return dead(job, "payload invalido", correlationId);
  }
  const payload = parsed.data;

  if (await alreadySent(db, job.dedupKey, job.id)) {
    await markJobDone(db, job.id);
    return "duplicated";
  }

  const supportEmail = await readSupportEmail(db);
  if (!supportEmail) {
    await markJobDead(db, job.id, "sin destinatario");
    return dead(job, "sin destinatario", correlationId);
  }

  const actorLabel = await readActorLabel(db, payload.actorUserId);
  const variables = buildPaymentConfigAlertVariables(payload, {
    actorLabel,
    supportUrl: `${getAppUrl()}/soporte`,
  });

  let sendError: string | null = null;
  let retryable = true;
  try {
    const sent = await emailPort.send({
      template: TEMPLATE,
      to: supportEmail,
      variables,
      correlationId,
      idempotencyKey:
        job.dedupKey ?? `payment-config:${payload.correlationId}`,
    });
    if (sent.ok) {
      await markJobDone(db, job.id);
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
    return dead(job, sendError ?? "send failed", correlationId);
  }
  await requeueJob(db, job.id, {
    attempts: job.attempts,
    now,
    error: sendError ?? "send failed",
  });
  return "retried";
}
