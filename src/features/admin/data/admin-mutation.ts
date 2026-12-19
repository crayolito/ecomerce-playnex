import { isIP } from "node:net";
import type { Pool, PoolClient } from "pg";
import type { z } from "zod";
import type { CatalogInvalidationKind } from "../../../lib/cache/catalog-tags";
import {
  CATALOG_CONFLICT,
  CATALOG_UNAVAILABLE,
  FORBIDDEN,
  INTERNAL_ERROR,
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
  getCorrelationId?: () => Promise<string | null>;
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

export type AdminActor = { userId: string; correlationId?: string | null };

export class AdminValidationError extends BusinessError {
  readonly fields: Record<string, string[]>;
  constructor(fields: Record<string, string[]>, code: string = VALIDATION_FAILED) {
    super(code);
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

/**
 * Override opcional del bucket: `admin:mutation:<userId>` por defecto, una clave
 * propia si el efecto lo pide. La clave puede depender del actor resuelto: el
 * test-send limita por admin (`admin:email_test:<userId>`), no por proceso.
 */
export type AdminRateLimit = {
  key: string | ((session: SessionDTO) => string);
  limit: number;
  windowMs: number;
};

function overrideKey(
  override: AdminRateLimit | undefined,
  session: SessionDTO,
): string {
  if (!override) return `admin:mutation:${session.userId}`;
  return typeof override.key === "function"
    ? override.key(session)
    : override.key;
}

function enforceRateLimit(
  deps: AdminDeps,
  action: string,
  session: SessionDTO,
  ip: string | null,
  override?: AdminRateLimit,
): void {
  const result = checkRateLimit({
    key: overrideKey(override, session),
    limit: override?.limit ?? ADMIN_MUTATION_LIMIT,
    windowMs: override?.windowMs ?? ADMIN_MUTATION_WINDOW_MS,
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

function toValidationError(
  error: z.ZodError,
  code: string = VALIDATION_FAILED,
): AdminValidationError {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_";
    (fields[key] ??= []).push(issue.code);
  }
  return new AdminValidationError(fields, code);
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === PG_UNIQUE_VIOLATION;
}

export type MutationErrorCodes = {
  validation?: string;
  conflict?: string;
  unavailable?: string;
};

type MutationSpec<S extends z.ZodType, T> = {
  /** `catalog.<entidad>.<verbo>` — va tal cual a `audit_log.action`. */
  action: string;
  entityType: string;
  invalidate: CatalogInvalidationKind | null;
  schema: S;
  /** Chequeos sobre el input crudo antes de Zod (p.ej. política de campos prohibidos). */
  precheck?: (raw: unknown) => void;
  /** Códigos de dominio opcionales; sin configurar conservan los del catálogo. */
  errorCodes?: MutationErrorCodes;
  /** Bucket propio opcional; por defecto `admin:mutation:<userId>`. */
  rateLimit?: AdminRateLimit;
  /** Efecto extra tras COMMIT (p.ej. revalidar tags de contenido); si falla, se loguea y no rompe la respuesta. */
  afterCommit?: () => void;
  mutate: (client: PoolClient, input: z.output<S>, actor: AdminActor) => Promise<MutationOutcome<T>>;
};

function failure(
  error: unknown,
  action: string,
  errorCodes?: MutationErrorCodes,
): ActionErrorShape {
  if (error instanceof RateLimitedError) {
    return toActionError({ code: error.code, correlationId: error.correlationId, retryAfterSec: error.retryAfterSec });
  }
  if (error instanceof AdminValidationError) {
    return toActionError({ code: error.code, correlationId: error.correlationId, fields: error.fields });
  }
  if (error instanceof BusinessError) return toActionError(error);
  if (isUniqueViolation(error)) {
    return toActionError(new BusinessError(errorCodes?.conflict ?? CATALOG_CONFLICT));
  }
  const unavailable = new BusinessError(errorCodes?.unavailable ?? CATALOG_UNAVAILABLE);
  console.error("admin catalog mutation failed", { action, correlationId: unavailable.correlationId, error });
  return toActionError(unavailable);
}

export type AuditBeforeAfter = {
  version: number;
  revision: number;
  contentHash: string;
  sections: string[];
};

/** Resumen acotado para `audit_log`: nunca incluye el JSON completo ni PII. */
export function auditBeforeAfter(input: {
  version: number;
  revision: number;
  contentHash: string;
  sections: readonly string[];
}): AuditBeforeAfter {
  return {
    version: input.version,
    revision: input.revision,
    contentHash: input.contentHash,
    sections: [...input.sections],
  };
}

export async function runAdminMutation<S extends z.ZodType, T>(
  deps: AdminDeps,
  raw: unknown,
  spec: MutationSpec<S, T>,
): Promise<ActionResult<T>> {
  let data: T;
  try {
    const ip = sanitizeIp(await deps.getIp());
    const correlationId = deps.getCorrelationId ? await deps.getCorrelationId() : null;
    const session = await requireAdmin(deps, spec.action, ip);
    enforceRateLimit(deps, spec.action, session, ip, spec.rateLimit);

    spec.precheck?.(raw);
    const parsed = spec.schema.safeParse(raw);
    if (!parsed.success) {
      throw toValidationError(parsed.error, spec.errorCodes?.validation);
    }

    const client = await deps.pool.connect();
    try {
      await client.query("BEGIN");
      try {
        const actor: AdminActor = correlationId
          ? { userId: session.userId, correlationId }
          : { userId: session.userId };
        const outcome = await spec.mutate(client, parsed.data, actor);
        // Mutación y audit en la MISMA transacción: no existe cambio sin rastro ni rastro sin cambio.
        await client.query(
          `INSERT INTO audit_log (actor_type, actor_user_id, action, entity_type, entity_id, before, after, ip, correlation_id)
           VALUES ('user', $1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8)`,
          [
            session.userId,
            spec.action,
            spec.entityType,
            outcome.entityId,
            outcome.before === null ? null : JSON.stringify(outcome.before),
            outcome.after === null ? null : JSON.stringify(outcome.after),
            ip,
            typeof correlationId === "string" ? correlationId.trim() || null : null,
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
    return failure(error, spec.action, spec.errorCodes);
  }

  // Tras el COMMIT: si la invalidación falla, el dato ya está guardado y no se reporta como fallo del write.
  if (spec.invalidate) {
    try {
      deps.invalidate(spec.invalidate);
    } catch (error) {
      console.error("catalog cache invalidation failed", { action: spec.action, error });
    }
  }
  if (spec.afterCommit) {
    try {
      spec.afterCommit();
    } catch (error) {
      console.error("admin mutation afterCommit failed", { action: spec.action, error });
    }
  }
  return { ok: true, data };
}

type ActionSpec<T> = {
  /** `email_templates.test_send` — va tal cual a `audit_log.action`. */
  action: string;
  entityType: string;
  rateLimit?: AdminRateLimit;
  /** Escrituras que deben vivir en la TX corta del audit (p. ej. un audit específico). */
  mutate?: (client: PoolClient, actor: AdminActor) => Promise<unknown>;
  /**
   * Efecto con I/O de red (SMTP) u otra operación que NO debe correr con una
   * transacción abierta. Se ejecuta antes de conectar para el audit.
   */
  run: (input: { actor: AdminActor; ip: string | null }) => Promise<{ data: T; after: unknown }>;
};

/**
 * Variante de `runAdminMutation` para efectos que no pueden retener una conexión
 * de BD durante la red (el test-send abre un socket SMTP). Mismo orden de
 * autorización y rate limit; el efecto corre FUERA de TX y el `audit_log` se
 * inserta después, en una transacción corta, con el resultado real.
 *
 * Si el efecto tuvo éxito y el audit falla, NO hay compensación posible: se
 * loguea y se devuelve `INTERNAL_ERROR` explícito (sin reintentar a ciegas).
 */
export async function runAdminAction<T>(
  deps: AdminDeps,
  spec: ActionSpec<T>,
): Promise<ActionResult<T>> {
  let sessionUserId: string;
  let ip: string | null;
  let correlationId: string | null;
  let outcome: { data: T; after: unknown };
  try {
    ip = sanitizeIp(await deps.getIp());
    correlationId = deps.getCorrelationId ? await deps.getCorrelationId() : null;
    const session = await requireAdmin(deps, spec.action, ip);
    sessionUserId = session.userId;
    enforceRateLimit(deps, spec.action, session, ip, spec.rateLimit);
    const actor: AdminActor = correlationId
      ? { userId: session.userId, correlationId }
      : { userId: session.userId };
    outcome = await spec.run({ actor, ip });
  } catch (error) {
    return failure(error, spec.action);
  }

  let client: PoolClient;
  try {
    client = await deps.pool.connect();
  } catch (error) {
    const connectFailure = new BusinessError(INTERNAL_ERROR);
    console.error("admin action audit connect failed", {
      action: spec.action,
      correlationId: connectFailure.correlationId,
      error,
    });
    return toActionError(connectFailure);
  }
  try {
    await client.query("BEGIN");
  } catch (error) {
    client.release();
    const auditFailure = new BusinessError(INTERNAL_ERROR);
    console.error("admin action audit failed", {
      action: spec.action,
      correlationId: auditFailure.correlationId,
      error,
    });
    return toActionError(auditFailure);
  }

  if (spec.mutate) {
    try {
      const actor: AdminActor = correlationId
        ? { userId: sessionUserId, correlationId }
        : { userId: sessionUserId };
      await spec.mutate(client, actor);
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        /* manda el error original */
      }
      client.release();
      if (error instanceof BusinessError) return failure(error, spec.action);
      const auditFailure = new BusinessError(INTERNAL_ERROR);
      console.error("admin action audit failed", {
        action: spec.action,
        correlationId: auditFailure.correlationId,
        error,
      });
      return toActionError(auditFailure);
    }
  }

  try {
    await client.query(
      `INSERT INTO audit_log (actor_type, actor_user_id, action, entity_type, entity_id, before, after, ip, correlation_id)
       VALUES ('user', $1, $2, $3, NULL, NULL, $4::jsonb, $5, $6)`,
      [
        sessionUserId,
        spec.action,
        spec.entityType,
        outcome.after === null ? null : JSON.stringify(outcome.after),
        ip,
        typeof correlationId === "string" ? correlationId.trim() || null : null,
      ],
    );
    await client.query("COMMIT");
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* manda el error original */
    }
    const auditFailure = new BusinessError(INTERNAL_ERROR);
    console.error("admin action audit failed", {
      action: spec.action,
      correlationId: auditFailure.correlationId,
      error,
    });
    return toActionError(auditFailure);
  } finally {
    client.release();
  }

  return { ok: true, data: outcome.data };
}

/** Lecturas admin: misma autorización (admin real), sin rate limit ni audit. */export async function runAdminRead<T>(
  deps: AdminDeps,
  action: string,
  read: (db: Pick<Pool, "query">, session: SessionDTO) => Promise<T>,
): Promise<ActionResult<T>> {
  try {
    const ip = sanitizeIp(await deps.getIp());
    const session = await requireAdmin(deps, action, ip);
    return { ok: true, data: await read(deps.pool, session) };
  } catch (error) {
    return failure(error, action);
  }
}

/**
 * Lecturas admin con rate limit y sin audit (p.ej. búsqueda server-side del
 * editor de home). Misma autorización y orden que las mutaciones.
 */
export async function runAdminLimitedRead<T>(
  deps: AdminDeps,
  action: string,
  rateLimit: AdminRateLimit,
  read: (db: Pick<Pool, "query">) => Promise<T>,
): Promise<ActionResult<T>> {
  try {
    const ip = sanitizeIp(await deps.getIp());
    const session = await requireAdmin(deps, action, ip);
    enforceRateLimit(deps, action, session, ip, rateLimit);
    return { ok: true, data: await read(deps.pool) };
  } catch (error) {
    return failure(error, action);
  }
}
