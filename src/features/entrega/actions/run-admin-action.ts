import "server-only";
import { isIP } from "node:net";
import { headers } from "next/headers";
import type { PoolClient } from "pg";
import type { z } from "zod";
import {
  CATALOG_UNAVAILABLE,
  FORBIDDEN,
  RATE_LIMITED,
  UNAUTHENTICATED,
  VALIDATION_FAILED,
} from "../../../lib/errors/codes";
import type { ActionErrorShape } from "../../../lib/errors/action-error";
import { toActionError } from "../../../lib/errors/action-error";
import { BusinessError } from "../../../lib/errors/problem";
import { withTransaction } from "../../../lib/db/with-transaction";
import { consoleSecuritySink } from "../../../lib/log/security-event";
import { checkRateLimit, type Clock } from "../../../lib/rate-limit/memory-rate-limit";
import { getSession } from "../../../lib/session/get-session";
import { resolveRequestIdsFromHeaders } from "../../../lib/errors/correlation";
import type { SessionDTO } from "../../../lib/session/types";

/** Rate limit de las acciones admin de Entrega (por acción y por admin). */
export const ENTREGA_ACTION_LIMIT = 30;
export const ENTREGA_ACTION_WINDOW_MS = 60_000;

export type ActionResult<T> = { ok: true; data: T } | ActionErrorShape;

type ActionSpec<S extends z.ZodType, T> = {
  /** `delivery.manual` / `delivery.retry` / `delivery.stock_released`. */
  action: string;
  rateLimitKey: (userId: string) => string;
  schema: S;
  work: (
    client: PoolClient,
    input: z.output<S>,
    actor: { userId: string; correlationId: string | null },
    ip: string | null,
  ) => Promise<T>;
};

function sanitizeIp(raw: string | null | undefined): string | null {
  const candidate = raw?.split(",")[0]?.trim();
  return candidate && isIP(candidate) !== 0 ? candidate : null;
}

class AdminValidationError extends BusinessError {
  readonly fields: Record<string, string[]>;
  constructor(fields: Record<string, string[]>) {
    super(VALIDATION_FAILED);
    this.fields = fields;
  }
}

class ActionRateLimitedError extends BusinessError {
  readonly retryAfterSec: number;
  constructor(retryAfterSec: number) {
    super(RATE_LIMITED);
    this.retryAfterSec = retryAfterSec;
  }
}

function toValidationError(error: z.ZodError): AdminValidationError {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_";
    (fields[key] ??= []).push(issue.code);
  }
  return new AdminValidationError(fields);
}

function rateLimitKeyFor(spec: { rateLimitKey: (userId: string) => string }, userId: string): string {
  return spec.rateLimitKey(userId);
}

async function requireAdmin(
  action: string,
  ip: string | null,
  clock?: Clock,
): Promise<SessionDTO> {
  const at = (clock?.now() ?? new Date()).toISOString();
  const session = await getSession();
  if (!session) {
    consoleSecuritySink({ event: "authn_missing", action, userId: null, ip, at });
    throw new BusinessError(UNAUTHENTICATED);
  }
  if (session.role !== "admin") {
    consoleSecuritySink({ event: "authz_denied", action, userId: session.userId, ip, at });
    throw new BusinessError(FORBIDDEN);
  }
  return session;
}

function failure(error: unknown, action: string): ActionErrorShape {
  if (error instanceof ActionRateLimitedError) {
    return toActionError({
      code: error.code,
      correlationId: error.correlationId,
      retryAfterSec: error.retryAfterSec,
    });
  }
  if (error instanceof AdminValidationError) {
    return toActionError({
      code: error.code,
      correlationId: error.correlationId,
      fields: error.fields,
    });
  }
  if (error instanceof BusinessError) return toActionError(error);
  const unavailable = new BusinessError(CATALOG_UNAVAILABLE);
  console.error("entrega admin action failed", {
    action,
    correlationId: unavailable.correlationId,
    error,
  });
  return toActionError(unavailable);
}

/**
 * Orquestador de las acciones admin de Entrega:
 * sesión → rol admin → rate limit por acción → validación → TX → COMMIT.
 * El `audit_log` lo escribe la función de aplicación dentro de la misma TX.
 */
export async function runEntregaAdminAction<S extends z.ZodType, T>(
  raw: unknown,
  spec: ActionSpec<S, T>,
): Promise<ActionResult<T>> {
  try {
    const requestHeaders = await headers();
    const ip = sanitizeIp(requestHeaders.get("x-forwarded-for"));
    const { correlationId } = resolveRequestIdsFromHeaders((name) =>
      requestHeaders.get(name),
    );
    const session = await requireAdmin(spec.action, ip);
    const limit = checkRateLimit({
      key: rateLimitKeyFor(spec, session.userId),
      limit: ENTREGA_ACTION_LIMIT,
      windowMs: ENTREGA_ACTION_WINDOW_MS,
    });
    if (!limit.allowed) {
      consoleSecuritySink({
        event: "rate_limited",
        action: spec.action,
        userId: session.userId,
        ip,
        at: new Date().toISOString(),
      });
      throw new ActionRateLimitedError(limit.retryAfterSec);
    }

    const parsed = spec.schema.safeParse(raw);
    if (!parsed.success) throw toValidationError(parsed.error);

    const data = await withTransaction((client) =>
      spec.work(client, parsed.data, { userId: session.userId, correlationId }, ip),
    );
    return { ok: true, data };
  } catch (error) {
    return failure(error, spec.action);
  }
}
