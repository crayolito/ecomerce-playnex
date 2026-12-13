import "server-only";
import type { Pool, PoolClient } from "pg";
import { getPool } from "../db/pool";
import { INVALID_CREDENTIALS, RATE_LIMITED, VALIDATION_FAILED, type AccesoError } from "../errors/codes";
import { newCorrelationId } from "../errors/correlation";
import { checkLoginRateLimits, type Clock } from "../rate-limit/memory-rate-limit";
import { systemClock } from "../session/types";
import { rotateSessionInTransaction } from "../session/rotate-session";
import type { SessionCookieFlags } from "../session/cookie-options";
import { isSessionRole, type SessionDTO, type SessionRole } from "../session/types";
import { parseLoginBody } from "./login-schema";
import { verifyPassword } from "./password";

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

export async function login(input: LoginInput, deps: LoginDeps = {}): Promise<LoginResult> {
  const correlationId = newCorrelationId();
  const clock = deps.clock ?? systemClock;
  const parsed = parseLoginBody({ email: input.email, password: input.password });
  if (!parsed.ok) {
    return { ok: false, error: { code: VALIDATION_FAILED, correlationId, fields: parsed.fields } };
  }

  const emailNorm = normalizeEmail(parsed.data.email);
  const ip = input.ip?.trim() || "0.0.0.0";
  const rate = checkLoginRateLimits({ ip, emailNormalized: emailNorm, clock });
  if (!rate.allowed) {
    logSecurityEvent({ type: "login_rate_limited", correlationId, ip, code: RATE_LIMITED });
    return { ok: false, error: { code: RATE_LIMITED, correlationId, retryAfterSec: rate.retryAfterSec, detail: "Demasiados intentos" } };
  }

  const pool = deps.pool ?? getPool();
  const findUser = deps.findUserByEmail ?? defaultFindUserByEmail;
  const verify = deps.verifyPasswordFn ?? verifyPassword;
  const user = await findUser(emailNorm, pool);

  if (
    !user ||
    user.deleted_at != null ||
    user.status !== "active" ||
    !isSessionRole(user.role) ||
    // Cuenta solo-Google: mismo INVALID_CREDENTIALS, sin revelar el método.
    !user.password_hash
  ) {
    logSecurityEvent({ type: "login_failed", correlationId, ip, userId: user?.id, code: INVALID_CREDENTIALS });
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
