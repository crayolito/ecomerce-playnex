import "server-only";
import type { Pool, PoolClient } from "pg";
import { getPool } from "../db/pool";
import { INTERNAL_ERROR, INVALID_CREDENTIALS, RATE_LIMITED, VALIDATION_FAILED, type AccesoError } from "../errors/codes";
import { newCorrelationId } from "../errors/correlation";
import { checkLoginRateLimits, type Clock, type RateLimitResult } from "../rate-limit/memory-rate-limit";
import { PostgresAttemptStore, type AttemptStore } from "./attempt-store";
import { consumePersistentLoginLimits } from "./login-rate-limit";
import { systemClock } from "../session/types";
import { rotateSessionInTransaction } from "../session/rotate-session";
import type { SessionCookieFlags } from "../session/cookie-options";
import { isSessionRole, type SessionDTO, type SessionRole } from "../session/types";
import { parseLoginBody } from "./login-schema";
import { verifyPassword } from "./password";
import { insertAudit } from "../audit/insert-audit";

/** Hash Argon2id válido para igualar el costo de verificación cuando no hay hash real. */
const DUMMY_PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$FNcguTbU6kqcvQmN776Yxw$yMwoGNfnQQoPvQaGdYSnfWibOk42PRPtehcYihOTtZc";

export type LoginAuditFailureEvent = {
  type: "auth_login_blocked_audit_failed";
  correlationId: string;
  userId: string;
  ip: string | null;
};

export type LoginInput = {
  email: string;
  password: string;
  /** IP ya resuelta por `resolveClientIp` (src/lib/net/client-ip.ts); null si no hay IP confiable. */
  ip?: string | null;
  existingToken?: string | null;
};
export type LoginResult =
  | { ok: true; data: { session: SessionDTO; setCookie: SessionCookieFlags } }
  | { ok: false; error: AccesoError };

export type LoginDeps = {
  pool?: Pool;
  clock?: Clock;
  verifyPasswordFn?: typeof verifyPassword;
  findUserByEmail?: (email: string, client: PoolClient | Pool) => Promise<UserRow | null>;
  auditLoginBlockedFn?: typeof insertAudit;
  auditFailureSink?: (event: LoginAuditFailureEvent) => void;
  /** Doble del límite. En producción, si falta, se usa `PostgresAttemptStore` (sin memoria). */
  checkRateLimit?: (input: {
    ip: string;
    emailNormalized: string;
    clock?: Clock;
  }) => Promise<RateLimitResult> | RateLimitResult;
  attemptStore?: AttemptStore;
};

type UserRow = {
  id: string; email: string; password_hash: string | null; role: string; status: string; deleted_at: Date | string | null;
};

function normalizeEmail(email: string): string { return email.trim().toLowerCase(); }

function failCredentials(correlationId: string): LoginResult {
  return { ok: false, error: { code: INVALID_CREDENTIALS, correlationId, detail: "Credenciales inválidas" } };
}

async function defaultFindUserByEmail(email: string, runner: PoolClient | Pool): Promise<UserRow | null> {
  const res = await runner.query<UserRow>(
    `SELECT id, email, password_hash, role, status, deleted_at FROM users WHERE lower(email::text) = lower($1) LIMIT 1`,
    [email],
  );
  return res.rows[0] ?? null;
}

function logSecurityEvent(event: Record<string, unknown>): void {
  console.info(JSON.stringify({ level: "security", ...event, at: new Date().toISOString() }));
}

function defaultAuditFailureSink(event: LoginAuditFailureEvent): void {
  console.warn(JSON.stringify({ level: "security", ...event, at: new Date().toISOString() }));
}

async function applyLoginRateLimit(
  input: { ip: string; emailNormalized: string; clock?: Clock },
  deps: LoginDeps,
  correlationId: string,
): Promise<RateLimitResult | "unavailable"> {
  try {
    if (deps.checkRateLimit) return await deps.checkRateLimit(input);
    if (deps.attemptStore || process.env.NODE_ENV === "production") {
      const store = deps.attemptStore ?? new PostgresAttemptStore(deps.pool ?? getPool());
      return await consumePersistentLoginLimits(store, input);
    }
    return checkLoginRateLimits(input);
  } catch {
    logSecurityEvent({ type: "login_rate_limit_unavailable", correlationId });
    return "unavailable";
  }
}

export async function login(input: LoginInput, deps: LoginDeps = {}): Promise<LoginResult> {
  const correlationId = newCorrelationId();
  const clock = deps.clock ?? systemClock;
  const parsed = parseLoginBody({ email: input.email, password: input.password });
  if (!parsed.ok) {
    return { ok: false, error: { code: VALIDATION_FAILED, correlationId, fields: parsed.fields } };
  }

  const emailNorm = normalizeEmail(parsed.data.email);
  const ip = input.ip?.trim() || "0.0.0.0";
  const rate = await applyLoginRateLimit({ ip, emailNormalized: emailNorm, clock }, deps, correlationId);
  if (rate === "unavailable") {
    return {
      ok: false,
      error: { code: INTERNAL_ERROR, correlationId, detail: "No pudimos comprobar el límite de intentos" },
    };
  }
  if (!rate.allowed) {
    logSecurityEvent({ type: "login_rate_limited", correlationId, ip, code: RATE_LIMITED });
    return { ok: false, error: { code: RATE_LIMITED, correlationId, retryAfterSec: rate.retryAfterSec, detail: "Demasiados intentos" } };
  }

  const pool = deps.pool ?? getPool();
  const findUser = deps.findUserByEmail ?? defaultFindUserByEmail;
  const verify = deps.verifyPasswordFn ?? verifyPassword;
  const user = await findUser(emailNorm, pool);

  if (!user) {
    logSecurityEvent({ type: "login_failed", correlationId, ip, userId: null, code: INVALID_CREDENTIALS });
    return failCredentials(correlationId);
  }

  const blockedAccount = user.deleted_at != null || user.status !== "active";
  if (
    blockedAccount ||
    !isSessionRole(user.role) ||
    // Cuenta solo-Google: mismo INVALID_CREDENTIALS, sin revelar el método.
    !user.password_hash
  ) {
    // AC-ACC-02: misma verificación Argon2 que el camino de contraseña incorrecta
    // para cuentas suspendidas/eliminadas (incluye hash dummy si no tienen password).
    if (blockedAccount) {
      await verify(parsed.data.password, user.password_hash ?? DUMMY_PASSWORD_HASH);
    }

    // AC-ACC-03: audit durable solo para usuario conocido suspendido/eliminado,
    // sin PII; un fallo de auditoría no altera la respuesta uniforme.
    if (blockedAccount) {
      const audit = deps.auditLoginBlockedFn ?? insertAudit;
      try {
        await audit(pool, {
          actorType: "user",
          actorUserId: user.id,
          action: "auth.login_blocked",
          entityType: "user",
          entityId: user.id,
          after: { status: user.deleted_at != null ? "deleted" : user.status },
          ip,
        });
      } catch {
        try {
          (deps.auditFailureSink ?? defaultAuditFailureSink)({
            type: "auth_login_blocked_audit_failed",
            correlationId,
            userId: user.id,
            ip,
          });
        } catch {
          /* el sink nunca cambia la respuesta */
        }
      }
    }

    logSecurityEvent({ type: "login_failed", correlationId, ip, userId: user.id, code: INVALID_CREDENTIALS });
    return failCredentials(correlationId);
  }

  if (!(await verify(parsed.data.password, user.password_hash))) {
    logSecurityEvent({ type: "login_failed", correlationId, ip, userId: user.id, code: INVALID_CREDENTIALS });
    return failCredentials(correlationId);
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const rotated = await rotateSessionInTransaction({
      userId: user.id, role: user.role as SessionRole, existingToken: input.existingToken, client, clock,
    });
    await client.query(`UPDATE users SET last_login_at = $1 WHERE id = $2`, [clock.now().toISOString(), user.id]);
    await client.query("COMMIT");
    return { ok: true, data: { session: rotated.created.session, setCookie: rotated.setCookie } };
  } catch (err) {
    try { await client.query("ROLLBACK"); } catch { /* original */ }
    throw err;
  } finally {
    client.release();
  }
}
