import "server-only";
import type { Pool } from "pg";
import { z } from "zod";
import {
  FORBIDDEN,
  PAYMENT_ALERT_NOT_CONFIGURED,
  PAYMENT_CONFIG_CONFLICT,
  PAYMENT_CONFIG_UNAVAILABLE,
  PAYMENT_CREDENTIAL_INVALID,
  RATE_LIMITED,
  UNAUTHENTICATED,
  VALIDATION_FAILED,
} from "../../../lib/errors/codes";
import { toActionError, type ActionErrorShape } from "../../../lib/errors/action-error";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { BusinessError } from "../../../lib/errors/problem";
import { consumeReauthProof } from "../../../lib/auth/reauth";
import {
  consoleSecuritySink,
  type SecurityEventSink,
} from "../../../lib/log/security-event";
import {
  checkRateLimit,
  type Clock,
} from "../../../lib/rate-limit/memory-rate-limit";
import type { SessionDTO } from "../../../lib/session/types";
import { invalidatePaymentCredentials } from "../../payments/application/payment-credentials-cache";
import { maskCredential } from "../../payments/domain/credential-mask";
import {
  getCredentialField,
  validateCredentialField,
} from "../../payments/domain/payment-method-schema";
import {
  openPaymentSecret,
  sealPaymentSecret,
  type OpenPaymentSecretResult,
  type SealPaymentSecretResult,
} from "../../../lib/crypto/payment-secret";
import {
  PAYMENT_CONFIG_ALERT_TYPE,
  paymentConfigAlertDedupKey,
  paymentConfigAlertPayloadSchema,
} from "../../../lib/email/payment-config-alert-contract";
import {
  ADMIN_MUTATION_LIMIT,
  ADMIN_MUTATION_WINDOW_MS,
  sanitizeIp,
  type ActionResult,
} from "../data/admin-mutation";
import {
  insertAuditLog,
  insertEmailJob,
  readCredentialForUpdate,
  readSupportEmail,
  upsertPaymentCredential,
} from "../data/payment-config-repository";
import { requireReauthProofId } from "./payment-config-reauth";

const ACTION = "payments.credential.update";
const OWN_RATE_LIMIT = 30;
const OWN_RATE_WINDOW_MS = 60_000;

const saveCredentialSchema = z
  .object({
    methodCode: z.string().min(1).max(64),
    fieldKey: z.string().min(1).max(64),
    value: z.string().min(1).max(16_384),
    expectedVersion: z.number().int().min(0).max(1_000_000),
    reauthProofId: z.string().uuid().optional(),
  })
  .strict();

export type SavePaymentCredentialDeps = {
  getSessionContext: () => Promise<{ session: SessionDTO; sessionId: string } | null>;
  getIp: () => Promise<string | null>;
  getCorrelationId?: () => Promise<string | null>;
  pool: Pick<Pool, "connect" | "query">;
  env?: Record<string, string | undefined>;
  clock?: Clock;
  securitySink?: SecurityEventSink;
  seal?: (plaintext: string, ctx: { methodCode: string; fieldKey: string }) => SealPaymentSecretResult;
  open?: (blob: Buffer | Uint8Array, ctx: { methodCode: string; fieldKey: string }) => OpenPaymentSecretResult;
  invalidate?: (methodCode: string) => void;
};

export type SavedCredentialDTO = {
  methodCode: string;
  fieldKey: string;
  configured: true;
  maskedHint: string;
  updatedAt: string;
  updatedBy: string;
  version: number;
  source: "database";
};

function validationFailure(error: z.ZodError): BusinessError {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_";
    (fields[key] ??= []).push(issue.code);
  }
  return new BusinessError(VALIDATION_FAILED, undefined, undefined, fields);
}

function rateLimitFailure(retryAfterSec: number): BusinessError {
  return new BusinessError(
    RATE_LIMITED,
    undefined,
    undefined,
    undefined,
    Math.max(1, Math.ceil(retryAfterSec)),
  );
}

function failure(error: unknown): ActionErrorShape {
  if (error instanceof BusinessError) return toActionError(error);
  const unavailable = new BusinessError(PAYMENT_CONFIG_UNAVAILABLE);
  console.error("payment credential save failed", {
    correlationId: unavailable.correlationId,
    action: ACTION,
  });
  return toActionError(unavailable);
}

/**
 * Guarda/reemplaza una credencial (U4.2): authz → rate limits → Zod strict →
 * proof obligatorio → TX (consume proof, dominio, support_email, cifrado, upsert
 * con versión, audit, job outbox) → COMMIT → invalidación de caché → DTO enmascarado.
 */
export async function savePaymentCredential(
  raw: unknown,
  deps: SavePaymentCredentialDeps,
): Promise<ActionResult<SavedCredentialDTO>> {
  const sink = deps.securitySink ?? consoleSecuritySink;
  const now = deps.clock?.now() ?? new Date();
  const at = now.toISOString();
  const seal = deps.seal ?? sealPaymentSecret;
  const open = deps.open ?? openPaymentSecret;
  const invalidate = deps.invalidate ?? invalidatePaymentCredentials;
  let saved: SavedCredentialDTO;

  try {
    const ip = sanitizeIp(await deps.getIp());
    const correlationId =
      (deps.getCorrelationId ? await deps.getCorrelationId() : null) ?? newCorrelationId();
    const context = await deps.getSessionContext();
    if (!context) {
      sink({ event: "authn_missing", action: ACTION, userId: null, ip, at });
      throw new BusinessError(UNAUTHENTICATED);
    }
    const { session, sessionId } = context;
    if (session.role !== "admin") {
      sink({ event: "authz_denied", action: ACTION, userId: session.userId, ip, at });
      throw new BusinessError(FORBIDDEN);
    }

    const globalLimit = checkRateLimit({
      key: `admin:mutation:${session.userId}`,
      limit: ADMIN_MUTATION_LIMIT,
      windowMs: ADMIN_MUTATION_WINDOW_MS,
      clock: deps.clock,
    });
    if (!globalLimit.allowed) {
      sink({ event: "rate_limited", action: ACTION, userId: session.userId, ip, at });
      throw rateLimitFailure(globalLimit.retryAfterSec);
    }
    const ownLimit = checkRateLimit({
      key: `payment_credential:save:${session.userId}`,
      limit: OWN_RATE_LIMIT,
      windowMs: OWN_RATE_WINDOW_MS,
      clock: deps.clock,
    });
    if (!ownLimit.allowed) {
      sink({ event: "rate_limited", action: ACTION, userId: session.userId, ip, at });
      throw rateLimitFailure(ownLimit.retryAfterSec);
    }

    const parsed = saveCredentialSchema.safeParse(raw);
    if (!parsed.success) throw validationFailure(parsed.error);
    const proofId = requireReauthProofId(parsed.data);
    const { methodCode, fieldKey, value, expectedVersion } = parsed.data;

    const client = await deps.pool.connect();
    let dto: SavedCredentialDTO;
    try {
      await client.query("BEGIN");
      try {
        await consumeReauthProof(client, {
          proofId,
          userId: session.userId,
          sessionId,
          scope: "payment_credential:write",
          now,
        });

        const domain = validateCredentialField(methodCode, fieldKey, value);
        if (!domain.ok) {
          throw new BusinessError(PAYMENT_CREDENTIAL_INVALID, domain.reason);
        }
        const field = getCredentialField(methodCode, fieldKey);
        if (!field) throw new BusinessError(PAYMENT_CREDENTIAL_INVALID);

        const supportEmail = await readSupportEmail(client);
        if (!supportEmail) throw new BusinessError(PAYMENT_ALERT_NOT_CONFIGURED);

        const previous = await readCredentialForUpdate(client, methodCode, fieldKey);
        let beforeMasked: string | null = null;
        if (previous) {
          const opened = open(previous.valueEnc, { methodCode, fieldKey });
          if (!opened.ok) throw new BusinessError(PAYMENT_CONFIG_UNAVAILABLE);
          beforeMasked = maskCredential(opened.value, field.mask);
        }

        const sealed = seal(domain.value, { methodCode, fieldKey });
        if (!sealed.ok) throw new BusinessError(PAYMENT_CONFIG_UNAVAILABLE);

        const upserted = await upsertPaymentCredential(client, {
          methodCode,
          fieldKey,
          valueEnc: sealed.blob,
          expectedVersion,
          actorUserId: session.userId,
          nowIso: at,
        });
        if (!upserted) throw new BusinessError(PAYMENT_CONFIG_CONFLICT);

        const afterMasked = maskCredential(domain.value, field.mask);
        const auditId = await insertAuditLog(client, {
          actorUserId: session.userId,
          action: ACTION,
          entityType: "payment_method_credential",
          entityId: upserted.id,
          before: {
            configured: previous !== null,
            maskedHint: beforeMasked,
            version: previous?.version ?? 0,
            updatedAt: previous?.updatedAt ?? null,
          },
          after: {
            configured: true,
            maskedHint: afterMasked,
            version: upserted.version,
            updatedAt: upserted.updatedAt,
          },
          ip,
          nowIso: at,
          correlationId,
        });

        const payload = paymentConfigAlertPayloadSchema.parse({
          methodCode,
          entityKind: "credential",
          fieldKey,
          change: previous ? "updated" : "created",
          maskedHint: afterMasked,
          actorUserId: session.userId,
          at,
          correlationId,
        });
        await insertEmailJob(client, {
          type: PAYMENT_CONFIG_ALERT_TYPE,
          payload,
          dedupKey: paymentConfigAlertDedupKey(auditId),
          nowIso: at,
        });

        await client.query("COMMIT");
        dto = {
          methodCode,
          fieldKey,
          configured: true,
          maskedHint: afterMasked,
          updatedAt: upserted.updatedAt,
          updatedBy: session.userId,
          version: upserted.version,
          source: "database",
        };
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch {
          /* manda el error original */
        }
        throw error;
      }
    } finally {
      client.release();
    }

    // Tras el COMMIT: la próxima lectura resuelve DB e ignora env.
    invalidate(methodCode);
    saved = dto;
  } catch (error) {
    return failure(error);
  }
  return { ok: true, data: saved };
}
