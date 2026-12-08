import { isIP } from "node:net";
import type { Pool, PoolClient } from "pg";
import type { z } from "zod";
import type { CatalogInvalidationKind } from "../../../lib/cache/catalog-tags";
import {
  CATALOG_CONFLICT,
  CATALOG_UNAVAILABLE,
  FORBIDDEN,
  RATE_LIMITED,
  UNAUTHENTICATED,
  VALIDATION_FAILED,
} from "../../../lib/errors/codes";
import type { ActionErrorShape } from "../../../lib/errors/action-error";
import { toActionError } from "../../../lib/errors/action-error";
import { BusinessError } from "../../../lib/errors/problem";
import { consoleSecuritySink, type SecurityEventSink } from "../../../lib/log/security-event";
import { checkRateLimit, type Clock } from "../../../lib/rate-limit/memory-rate-limit";
import type { SessionDTO } from "../../../lib/session/types";

/**
 * Orquestador de mutaciones admin del catálogo. Orden fijo (no negociable):
 * sesión → rol admin → rate limit → validación → TX { mutación + audit_log } → invalidar caché.
 * La autorización va ANTES de validar: un no-admin no aprende nada del shape del input.
 */

export const ADMIN_MUTATION_LIMIT = 30;
export const ADMIN_MUTATION_WINDOW_MS = 60_000;
const PG_UNIQUE_VIOLATION = "23505";

export type AdminDeps = {
  getSession: () => Promise<SessionDTO | null>;
  /** IP del request (ya extraída del proxy); `null` si no hay o no es válida. */
  getIp: () => Promise<string | null>;
  pool: Pick<Pool, "connect" | "query">;
  invalidate: (kind: CatalogInvalidationKind) => void;
  clock?: Clock;
  securitySink?: SecurityEventSink;
};

export type ActionResult<T> = { ok: true; data: T } | ActionErrorShape;

export type MutationOutcome<T> = {
  entityId: string | null;
  before: unknown;
  after: unknown;
  data: T;
};

export type AdminActor = { userId: string };

export class AdminValidationError extends BusinessError {
  readonly fields: Record<string, string[]>;
  constructor(fields: Record<string, string[]>) {
    super(VALIDATION_FAILED);
    this.fields = fields;
  }
}

export class RateLimitedError extends BusinessError {
  readonly retryAfterSec: number;
  constructor(retryAfterSec: number) {
    super(RATE_LIMITED);
    this.retryAfterSec = retryAfterSec;
  }
}

/** Solo IPs válidas llegan a `audit_log.ip` (inet): un header basura no rompe el audit ni lo envenena. */
export function sanitizeIp(raw: string | null | undefined): string | null {
  const candidate = raw?.split(",")[0]?.trim();
  return candidate && isIP(candidate) !== 0 ? candidate : null;
}

async function requireAdmin(deps: AdminDeps, action: string, ip: string | null): Promise<SessionDTO> {
  const sink = deps.securitySink ?? consoleSecuritySink;
  const at = (deps.clock?.now() ?? new Date()).toISOString();
  const session = await deps.getSession();
  if (!session) {
    sink({ event: "authn_missing", action, userId: null, ip, at });
    throw new BusinessError(UNAUTHENTICATED);
  }
  if (session.role !== "admin") {
    sink({ event: "authz_denied", action, userId: session.userId, ip, at });
    throw new BusinessError(FORBIDDEN);
  }
  return session;
}

function enforceRateLimit(deps: AdminDeps, action: string, session: SessionDTO, ip: string | null): void {
  const result = checkRateLimit({
    key: `admin:mutation:${session.userId}`,
    limit: ADMIN_MUTATION_LIMIT,
    windowMs: ADMIN_MUTATION_WINDOW_MS,
    clock: deps.clock,
  });
  if (result.allowed) return;
  (deps.securitySink ?? consoleSecuritySink)({
    event: "rate_limited",
    action,
    userId: session.userId,
    ip,
    at: (deps.clock?.now() ?? new Date()).toISOString(),
  });
  throw new RateLimitedError(result.retryAfterSec);
}

function toValidationError(error: z.ZodError): AdminValidationError {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_";
    (fields[key] ??= []).push(issue.code);
  }
  return new AdminValidationError(fields);
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === PG_UNIQUE_VIOLATION;
}

type MutationSpec<S extends z.ZodType, T> = {
  /** `catalog.<entidad>.<verbo>` — va tal cual a `audit_log.action`. */
  action: string;
  entityType: string;
  invalidate: CatalogInvalidationKind | null;
  schema: S;
  /** Chequeos sobre el input crudo antes de Zod (p.ej. política de campos prohibidos). */
  precheck?: (raw: unknown) => void;
  mutate: (client: PoolClient, input: z.output<S>, actor: AdminActor) => Promise<MutationOutcome<T>>;
};

function failure(error: unknown, action: string): ActionErrorShape {
  if (error instanceof RateLimitedError) {
    return toActionError({ code: error.code, correlationId: error.correlationId, retryAfterSec: error.retryAfterSec });
  }
  if (error instanceof AdminValidationError) {
    return toActionError({ code: error.code, correlationId: error.correlationId, fields: error.fields });
  }
  if (error instanceof BusinessError) return toActionError(error);
  if (isUniqueViolation(error)) return toActionError(new BusinessError(CATALOG_CONFLICT));
  const unavailable = new BusinessError(CATALOG_UNAVAILABLE);
  console.error("admin catalog mutation failed", { action, correlationId: unavailable.correlationId, error });
  return toActionError(unavailable);
}

export async function runAdminMutation<S extends z.ZodType, T>(
  deps: AdminDeps,
  raw: unknown,
  spec: MutationSpec<S, T>,
): Promise<ActionResult<T>> {
  let data: T;
  try {
    const ip = sanitizeIp(await deps.getIp());
    const session = await requireAdmin(deps, spec.action, ip);
    enforceRateLimit(deps, spec.action, session, ip);

    spec.precheck?.(raw);
    const parsed = spec.schema.safeParse(raw);
    if (!parsed.success) throw toValidationError(parsed.error);

    const client = await deps.pool.connect();
    try {
      await client.query("BEGIN");
      try {
        const outcome = await spec.mutate(client, parsed.data, { userId: session.userId });
        // Mutación y audit en la MISMA transacción: no existe cambio sin rastro ni rastro sin cambio.
        await client.query(
          `INSERT INTO audit_log (actor_type, actor_user_id, action, entity_type, entity_id, before, after, ip)
           VALUES ('user', $1, $2, $3, $4, $5::jsonb, $6::jsonb, $7)`,
          [
            session.userId,
            spec.action,
            spec.entityType,
            outcome.entityId,
            outcome.before === null ? null : JSON.stringify(outcome.before),
            outcome.after === null ? null : JSON.stringify(outcome.after),
            ip,
          ],
        );
        await client.query("COMMIT");
        data = outcome.data;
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
  } catch (error) {
    return failure(error, spec.action);
  }

  // Tras el COMMIT: si la invalidación falla, el dato ya está guardado y no se reporta como fallo del write.
  if (spec.invalidate) {
    try {
      deps.invalidate(spec.invalidate);
    } catch (error) {
      console.error("catalog cache invalidation failed", { action: spec.action, error });
    }
  }
  return { ok: true, data };
}

/** Lecturas admin: misma autorización (admin real), sin rate limit ni audit. */
export async function runAdminRead<T>(
  deps: AdminDeps,
  action: string,
  read: (db: Pick<Pool, "query">) => Promise<T>,
): Promise<ActionResult<T>> {
  try {
    const ip = sanitizeIp(await deps.getIp());
    await requireAdmin(deps, action, ip);
    return { ok: true, data: await read(deps.pool) };
  } catch (error) {
    return failure(error, action);
  }
}
