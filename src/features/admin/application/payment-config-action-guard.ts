import "server-only";
import type { Pool } from "pg";
import {
  FORBIDDEN,
  PAYMENT_CONFIG_UNAVAILABLE,
  RATE_LIMITED,
  UNAUTHENTICATED,
  VALIDATION_FAILED,
} from "../../../lib/errors/codes";
import { toActionError, type ActionErrorShape } from "../../../lib/errors/action-error";
import { BusinessError } from "../../../lib/errors/problem";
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
  sanitizeIp,
} from "../data/admin-mutation";

export type PaymentActionDepsBase = {
  getSessionContext: () => Promise<{ session: SessionDTO; sessionId: string } | null>;
  getIp: () => Promise<string | null>;
  getCorrelationId?: () => Promise<string | null>;
  pool: Pick<Pool, "connect" | "query">;
  clock?: Clock;
  securitySink?: SecurityEventSink;
};

export type AuthorizedAdmin = {
  session: SessionDTO;
  sessionId: string;
  ip: string | null;
  correlationId: string | null;
  at: string;
  now: Date;
  sink: SecurityEventSink;
};

export type PaymentActionAuthDeps = Pick<
  PaymentActionDepsBase,
  "getSessionContext" | "getIp" | "getCorrelationId" | "clock" | "securitySink"
>;

export async function authorizePaymentAdmin(
  deps: PaymentActionAuthDeps,
  action: string,
): Promise<AuthorizedAdmin> {
  const sink = deps.securitySink ?? consoleSecuritySink;
  const now = deps.clock?.now() ?? new Date();
  const at = now.toISOString();
  const ip = sanitizeIp(await deps.getIp());
  const correlationId = deps.getCorrelationId ? await deps.getCorrelationId() : null;
  const context = await deps.getSessionContext();
  if (!context) {
    sink({ event: "authn_missing", action, userId: null, ip, at });
    throw new BusinessError(UNAUTHENTICATED);
  }
  const { session, sessionId } = context;
  if (session.role !== "admin") {
    sink({ event: "authz_denied", action, userId: session.userId, ip, at });
    throw new BusinessError(FORBIDDEN);
  }
  return { session, sessionId, ip, correlationId, at, now, sink };
}

export function enforcePaymentRateLimits(
  ctx: AuthorizedAdmin,
  input: {
    action: string;
    ownKey: string;
    ownLimit: number;
    ownWindowMs: number;
    clock?: Clock;
  },
): void {
  const globalLimit = checkRateLimit({
    key: `admin:mutation:${ctx.session.userId}`,
    limit: ADMIN_MUTATION_LIMIT,
    windowMs: ADMIN_MUTATION_WINDOW_MS,
    clock: input.clock,
  });
  if (!globalLimit.allowed) {
    ctx.sink({
      event: "rate_limited",
      action: input.action,
      userId: ctx.session.userId,
      ip: ctx.ip,
      at: ctx.at,
    });
    throw rateLimited(globalLimit.retryAfterSec);
  }
  const ownLimit = checkRateLimit({
    key: input.ownKey,
    limit: input.ownLimit,
    windowMs: input.ownWindowMs,
    clock: input.clock,
  });
  if (!ownLimit.allowed) {
    ctx.sink({
      event: "rate_limited",
      action: input.action,
      userId: ctx.session.userId,
      ip: ctx.ip,
      at: ctx.at,
    });
    throw rateLimited(ownLimit.retryAfterSec);
  }
}

export function rateLimited(retryAfterSec: number): BusinessError {
  return new BusinessError(
    RATE_LIMITED,
    undefined,
    undefined,
    undefined,
    Math.max(1, Math.ceil(retryAfterSec)),
  );
}

export function validationFailure(error: {
  issues: ReadonlyArray<{ path: PropertyKey[]; code: string }>;
}): BusinessError {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.map(String).join(".") : "_";
    (fields[key] ??= []).push(issue.code);
  }
  return new BusinessError(VALIDATION_FAILED, undefined, undefined, fields);
}

export function actionFailure(error: unknown, action: string): ActionErrorShape {
  if (error instanceof BusinessError) return toActionError(error);
  const unavailable = new BusinessError(PAYMENT_CONFIG_UNAVAILABLE);
  console.error("payment config action failed", {
    correlationId: unavailable.correlationId,
    action,
  });
  return toActionError(unavailable);
}

export function isPgUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "23505"
  );
}
