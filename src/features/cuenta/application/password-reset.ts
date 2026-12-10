import "server-only";
import type { Pool } from "pg";
import { hashPassword } from "../../../lib/auth/password";
import {
  PASSWORD_POLICY_VIOLATION,
  RATE_LIMITED,
  TOKEN_INVALID,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { validatePassword } from "../../../lib/account/password-policy";
import {
  checkRateLimits,
  resetAccountSpec,
  resetCompleteIpSpec,
  resetIpSpec,
} from "../../../lib/account/rate-limit-keys";
import { logSecurityEvent } from "../../../lib/account/security-log";
import { resetPasswordUrl } from "../../../lib/account/links";
import { consumeUserToken } from "../../../lib/account/tokens/consume-user-token";
import { issueUserToken } from "../../../lib/account/tokens/issue-user-token";
import { getPool } from "../../../lib/db/pool";
import { createSession } from "../../../lib/session/create-session";
import { revokeAllSessions } from "../../../lib/session/revoke-all-sessions";
import {
  isSessionRole,
  systemClock,
  type Clock,
  type SessionDTO,
} from "../../../lib/session/types";
import { assertLoginAllowed } from "../../antifraud/application/assert-login-allowed";
import type { TransactionalEmailPort } from "../../checkout/lib/email/transactional-email";
import type { CaptchaPort } from "../../checkout/lib/ports";
import { getCaptchaPort } from "../lib/captcha";
import { getTransactionalEmailPort } from "../lib/email";

export type PasswordResetDeps = {
  pool?: Pool;
  captcha?: CaptchaPort;
  emailPort?: TransactionalEmailPort;
  clock?: Clock;
  hashPasswordFn?: typeof hashPassword;
};

function logInternal(event: string, error: unknown): void {
  console.error(
    JSON.stringify({
      level: "error",
      event,
      error: error instanceof Error ? error.message : String(error),
    }),
  );
}

/**
 * Solicitud de recuperación (AC-R1/R2/R8): Turnstile antes de la query, token
 * solo para cuentas elegibles y SIEMPRE la misma respuesta. Nunca consulta el
 * puerto de login (el borde se evalúa recién en `complete`).
 */
export async function requestPasswordReset(
  input: { email: string; turnstileToken: string; ip: string | null },
  deps: PasswordResetDeps = {},
): Promise<void> {
  const correlationId = newCorrelationId();
  const pool = deps.pool ?? getPool();
  const clock = deps.clock ?? systemClock;
  const captcha = deps.captcha ?? getCaptchaPort();
  const emailPort = deps.emailPort ?? getTransactionalEmailPort();

  const rate = checkRateLimits([resetIpSpec(input.ip), resetAccountSpec(input.email)], clock);
  if (!rate.allowed) {
    logSecurityEvent({ type: "rate_limited", correlationId, ip: input.ip, outcome: "denied" });
    throw new BusinessError(RATE_LIMITED);
  }

  try {
    await captcha.verify({ token: input.turnstileToken, remoteIp: input.ip });
  } catch (error) {
    logSecurityEvent({ type: "captcha_failed", correlationId, ip: input.ip, outcome: "denied" });
    throw error;
  }

  const client = await pool.connect();
  let target:
    | { userId: string; email: string; fullName: string | null; plaintext: string; tokenId: string }
    | null = null;
  try {
    await client.query("BEGIN");
    const found = await client.query<{
      id: string;
      email: string;
      full_name: string | null;
    }>(
      `SELECT id, email, full_name
         FROM users
        WHERE lower(email::text) = lower($1)
          AND deleted_at IS NULL
          AND anonymized_at IS NULL
          AND status = 'active'
        FOR UPDATE`,
      [input.email],
    );
    const row = found.rows[0];
    if (row) {
      const token = await issueUserToken({
        userId: row.id,
        purpose: "password_reset",
        client,
        clock,
      });
      if (token.ok) {
        target = {
          userId: row.id,
          email: row.email,
          fullName: row.full_name,
          plaintext: token.plaintext,
          tokenId: token.tokenId,
        };
      }
    }
    await client.query("COMMIT");
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* el error original manda */
    }
    throw error;
  } finally {
    client.release();
  }

  logSecurityEvent({ type: "password_reset_requested", correlationId, userId: target?.userId ?? null, ip: input.ip });

  if (!target) return;

  try {
    const sent = await emailPort.send({
      template: "cuenta.password_reset",
      to: target.email,
      variables: {
        fullName: target.fullName ?? "",
        resetUrl: resetPasswordUrl(target.plaintext),
        expiresInMinutes: 30,
      },
      correlationId,
      idempotencyKey: `password_reset:${target.userId}:${target.tokenId}`,
    });
    if (!sent.ok) logInternal("reset_email_not_sent", sent.code);
  } catch (error) {
    logInternal("reset_email_failed", error);
  }
}

/**
 * Completar recuperación (AC-R3/R7): consume → cambia hash → revoca TODO →
 * borde de login → sesión nueva, en una sola TX. Un deny de borde revierte
 * todo (token no consumido, hash sin cambiar) y no devuelve cookie.
 */
export async function completePasswordReset(
  input: {
    token: string;
    newPassword: string;
    ip: string | null;
    fingerprintHeader: string | null;
  },
  deps: PasswordResetDeps = {},
): Promise<{ session: SessionDTO; plaintext: string }> {
  const correlationId = newCorrelationId();
  const pool = deps.pool ?? getPool();
  const clock = deps.clock ?? systemClock;
  const hash = deps.hashPasswordFn ?? hashPassword;

  const rate = checkRateLimits([resetCompleteIpSpec(input.ip)], clock);
  if (!rate.allowed) {
    logSecurityEvent({ type: "rate_limited", correlationId, ip: input.ip, outcome: "denied" });
    throw new BusinessError(RATE_LIMITED);
  }

  const policy = validatePassword(input.newPassword);
  if (!policy.ok) {
    throw new BusinessError(PASSWORD_POLICY_VIOLATION, undefined, correlationId, {
      password: policy.codes,
    });
  }

  // CPU fuera de la TX (Argon2id).
  const passwordHash = await hash(input.newPassword);

  const client = await pool.connect();
  let created: { session: SessionDTO; plaintext: string } | null = null;
  try {
    await client.query("BEGIN");
    const consumed = await consumeUserToken({
      plaintext: input.token,
      purpose: "password_reset",
      client,
      clock,
    });
    if (!consumed.ok) throw new BusinessError(TOKEN_INVALID);

    const updated = await client.query<{ role: string }>(
      `UPDATE users
          SET password_hash = $1, updated_at = now()
        WHERE id = $2 AND deleted_at IS NULL
        RETURNING role`,
      [passwordHash, consumed.userId],
    );
    const role = updated.rows[0]?.role;
    if (!role || !isSessionRole(role)) throw new BusinessError(TOKEN_INVALID);

    await revokeAllSessions(consumed.userId, { client, clock });

    // Borde de login ANTES de crear la sesión: deny ⇒ rollback de todo.
    await assertLoginAllowed(client, {
      userId: consumed.userId,
      ip: input.ip,
      fingerprintHeader: input.fingerprintHeader,
    });

    const session = await createSession({
      userId: consumed.userId,
      role,
      client,
      clock,
    });
    created = { session: session.session, plaintext: session.plaintext };
    await client.query("COMMIT");
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* el error original manda */
    }
    throw error;
  } finally {
    client.release();
  }

  if (!created) throw new Error("completePasswordReset: TX sin sesión");

  logSecurityEvent({
    type: "password_reset_completed",
    correlationId,
    userId: created.session.userId,
    ip: input.ip,
  });
  return created;
}
