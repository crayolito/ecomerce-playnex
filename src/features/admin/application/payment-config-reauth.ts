import "server-only";
import { isIP } from "node:net";
import { z } from "zod";
import {
  FORBIDDEN,
  PASSWORD_NOT_SET,
  PAYMENT_CONFIG_UNAVAILABLE,
  RATE_LIMITED,
  REAUTH_FAILED,
  REAUTH_LOCKED,
  REAUTH_REQUIRED,
  UNAUTHENTICATED,
  VALIDATION_FAILED,
} from "../../../lib/errors/codes";
import { toActionError, type ActionErrorShape } from "../../../lib/errors/action-error";
import { BusinessError } from "../../../lib/errors/problem";
import { verifyPassword } from "../../../lib/auth/password";
import {
  REAUTH_ACTION_LIMIT,
  REAUTH_SCOPES,
  REAUTH_WINDOW_MS,
  createPostgresReauthAttemptStore,
  issueReauthProof,
  reauthAttemptKey,
  type ReauthAttemptStore,
  type ReauthDb,
  type ReauthScope,
} from "../../../lib/auth/reauth";
import {
  consoleSecuritySink,
  type SecurityEventSink,
} from "../../../lib/log/security-event";
import {
  checkRateLimit,
  type Clock,
} from "../../../lib/rate-limit/memory-rate-limit";
import type { SessionDTO } from "../../../lib/session/types";
import {
  ADMIN_MUTATION_LIMIT,
  ADMIN_MUTATION_WINDOW_MS,
  type ActionResult,
} from "../data/admin-mutation";

const ACTION = "payment_config.reauth";

const REAUTH_INPUT_SCHEMA = z
  .object({
    password: z.string().min(1).max(200),
    scope: z.enum(REAUTH_SCOPES),
  })
  .strict();

export type PaymentReauthDeps = {
  getSessionContext: () => Promise<{ session: SessionDTO; sessionId: string } | null>;
  getIp: () => Promise<string | null>;
  getCorrelationId?: () => Promise<string | null>;
  pool: ReauthDb;
  clock?: Clock;
  securitySink?: SecurityEventSink;
  attemptStore?: ReauthAttemptStore;
};

export type PaymentReauthResult = {
  proofId: string;
  expiresAt: string;
  scope: ReauthScope;
};

export function sanitizeReauthIp(raw: string | null | undefined): string | null {
  const candidate = raw?.split(",")[0]?.trim();
  return candidate && isIP(candidate) !== 0 ? candidate : null;
}

function validationFailure(error: z.ZodError): BusinessError {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_";
    (fields[key] ??= []).push(issue.code);
  }
  return new BusinessError(VALIDATION_FAILED, undefined, undefined, fields);
}

function rateLimitError(retryAfterSec: number): BusinessError {
  return new BusinessError(
    RATE_LIMITED,
    undefined,
    undefined,
    undefined,
    Math.max(1, Math.ceil(retryAfterSec)),
  );
}

function lockedError(retryAfterSec: number): BusinessError {
  return new BusinessError(
    REAUTH_LOCKED,
    undefined,
    undefined,
    undefined,
    Math.max(1, Math.ceil(retryAfterSec)),
  );
}

function failure(error: unknown): ActionErrorShape {
  if (error instanceof BusinessError) return toActionError(error);
  const unavailable = new BusinessError(PAYMENT_CONFIG_UNAVAILABLE);
  console.error("payment config reauth failed", {
    correlationId: unavailable.correlationId,
  });
  return toActionError(unavailable);
}

/**
 * Re-auth admin con orden fijo: authn → rol admin → rate limit (global 30/min +
 * usuario 10/15m + IP 10/15m) → Zod strict → lockout por (userId, sessionId) →
 * password_hash nulo → verifyPassword → proof + eventos sin secretos.
 */
export async function requestPaymentConfigReauth(
  raw: unknown,
  deps: PaymentReauthDeps,
): Promise<ActionResult<PaymentReauthResult>> {
  const sink = deps.securitySink ?? consoleSecuritySink;
  const now = deps.clock?.now() ?? new Date();
  const at = now.toISOString();
  try {
    const ip = sanitizeReauthIp(await deps.getIp());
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
      throw rateLimitError(globalLimit.retryAfterSec);
    }
    const userLimit = checkRateLimit({
      key: `payment_reauth:user:${session.userId}`,
      limit: REAUTH_ACTION_LIMIT,
      windowMs: REAUTH_WINDOW_MS,
      clock: deps.clock,
    });
    if (!userLimit.allowed) {
      sink({ event: "rate_limited", action: ACTION, userId: session.userId, ip, at });
      throw rateLimitError(userLimit.retryAfterSec);
    }
    const ipLimit = checkRateLimit({
      key: `payment_reauth:ip:${ip ?? "unknown"}`,
      limit: REAUTH_ACTION_LIMIT,
      windowMs: REAUTH_WINDOW_MS,
      clock: deps.clock,
    });
    if (!ipLimit.allowed) {
      sink({ event: "rate_limited", action: ACTION, userId: session.userId, ip, at });
      throw rateLimitError(ipLimit.retryAfterSec);
    }

    const parsed = REAUTH_INPUT_SCHEMA.safeParse(raw);
    if (!parsed.success) throw validationFailure(parsed.error);
    const { password, scope } = parsed.data;

    const store = deps.attemptStore ?? createPostgresReauthAttemptStore(deps.pool);
    const attemptKey = reauthAttemptKey(session.userId, sessionId);
    const lock = await store.checkLocked(attemptKey, now);
    if (lock.locked) {
      sink({ event: "rate_limited", action: ACTION, userId: session.userId, ip, at });
      throw lockedError(lock.retryAfterSec);
    }

    const userResult = await deps.pool.query(
      `SELECT password_hash FROM users WHERE id = $1 LIMIT 1`,
      [session.userId],
    );
    const userRow = userResult.rows[0];
    const passwordHash =
      typeof userRow === "object" &&
      userRow !== null &&
      "password_hash" in userRow &&
      typeof userRow.password_hash === "string"
        ? userRow.password_hash
        : null;
    if (!passwordHash) {
      throw new BusinessError(PASSWORD_NOT_SET);
    }

    const valid = await verifyPassword(password, passwordHash);
    if (!valid) {
      const recorded = await store.recordFailure(attemptKey, now);
      sink({
        event: "admin.reauth_failed",
        action: ACTION,
        userId: session.userId,
        ip,
        at,
      });
      if (recorded.locked) throw lockedError(recorded.retryAfterSec);
      throw new BusinessError(REAUTH_FAILED);
    }

    const issued = await issueReauthProof(deps.pool, {
      userId: session.userId,
      sessionId,
      scope,
      now,
    });
    sink({
      event: "admin.reauth_granted",
      action: ACTION,
      userId: session.userId,
      ip,
      at,
    });
    return { ok: true, data: issued };
  } catch (error) {
    return failure(error);
  }
}

/** Helper para mutaciones: exige y consume proof en la TX (U4/U5). */
export function requireReauthProofId(raw: unknown): string {
  if (
    typeof raw === "object" &&
    raw !== null &&
    "reauthProofId" in raw &&
    typeof raw.reauthProofId === "string" &&
    raw.reauthProofId.length > 0
  ) {
    return raw.reauthProofId;
  }
  throw new BusinessError(REAUTH_REQUIRED);
}
