import "server-only";
import type { Pool } from "pg";
import { RATE_LIMITED, TOKEN_INVALID } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { newCorrelationId } from "../../../lib/errors/correlation";
import {
  checkRateLimits,
  verifyConfirmIpSpec,
  verifyResendIpSpec,
  verifyResendUserSpec,
} from "../../../lib/account/rate-limit-keys";
import { logSecurityEvent } from "../../../lib/account/security-log";
import { verifyEmailUrl } from "../../../lib/account/links";
import { consumeUserToken } from "../../../lib/account/tokens/consume-user-token";
import { issueUserToken } from "../../../lib/account/tokens/issue-user-token";
import { getPool } from "../../../lib/db/pool";
import { systemClock, type Clock } from "../../../lib/session/types";
import type { TransactionalEmailPort } from "../../checkout/lib/email/transactional-email";
import { getTransactionalEmailPort } from "../lib/email";

export type EmailVerificationDeps = {
  pool?: Pool;
  emailPort?: TransactionalEmailPort;
  clock?: Clock;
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
 * Confirmación de correo (AC-V3/V4/V5): POST, consumo atómico del token y
 * `email_verified_at` monotónico en la MISMA TX. Token inválido ⇒ un único
 * `TOKEN_INVALID` (inexistente/vencido/usado/invalidado).
 */
export async function confirmEmailVerification(
  input: { token: string; ip: string | null; correlationId?: string | null },
  deps: EmailVerificationDeps = {},
): Promise<{ emailVerifiedAt: string }> {
  const correlationId = input.correlationId ?? newCorrelationId();
  const pool = deps.pool ?? getPool();
  const clock = deps.clock ?? systemClock;
  const now = clock.now();

  const rate = checkRateLimits([verifyConfirmIpSpec(input.ip)], clock);
  if (!rate.allowed) {
    logSecurityEvent({ type: "rate_limited", correlationId, ip: input.ip, outcome: "denied" });
    throw new BusinessError(RATE_LIMITED);
  }

  const client = await pool.connect();
  let emailVerifiedAt: Date | string;
  let verifiedUserId: string | null = null;
  try {
    await client.query("BEGIN");
    const consumed = await consumeUserToken({
      plaintext: input.token,
      purpose: "email_verify",
      client,
      clock,
    });
    if (!consumed.ok) throw new BusinessError(TOKEN_INVALID);
    verifiedUserId = consumed.userId;

    const updated = await client.query<{ email_verified_at: Date | string }>(
      `UPDATE users
          SET email_verified_at = $1
        WHERE id = $2 AND email_verified_at IS NULL
        RETURNING email_verified_at`,
      [now.toISOString(), consumed.userId],
    );
    if (updated.rows[0]) {
      emailVerifiedAt = updated.rows[0].email_verified_at;
    } else {
      // Idempotente: ya estaba verificado; nunca se limpia (AC-V4).
      const current = await client.query<{ email_verified_at: Date | string | null }>(
        `SELECT email_verified_at FROM users WHERE id = $1`,
        [consumed.userId],
      );
      const value = current.rows[0]?.email_verified_at;
      if (!value) throw new BusinessError(TOKEN_INVALID);
      emailVerifiedAt = value;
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

  logSecurityEvent({
    type: "email_verify_consumed",
    correlationId,
    userId: verifiedUserId,
    ip: input.ip,
  });
  return { emailVerifiedAt: new Date(emailVerifiedAt).toISOString() };
}

/**
 * Reenvío (AC-V2/V8): usa el correo del usuario de la sesión —nunca un email
 * del body—, invalida el token anterior y envía post-commit.
 */
export async function resendEmailVerification(
  input: { userId: string; ip: string | null; correlationId?: string | null },
  deps: EmailVerificationDeps = {},
): Promise<{ alreadyVerified: boolean }> {
  const correlationId = input.correlationId ?? newCorrelationId();
  const pool = deps.pool ?? getPool();
  const clock = deps.clock ?? systemClock;
  const emailPort = deps.emailPort ?? getTransactionalEmailPort();

  const rate = checkRateLimits(
    [verifyResendUserSpec(input.userId), verifyResendIpSpec(input.ip)],
    clock,
  );
  if (!rate.allowed) {
    logSecurityEvent({ type: "rate_limited", correlationId, userId: input.userId, ip: input.ip, outcome: "denied" });
    throw new BusinessError(RATE_LIMITED);
  }

  const user = await pool.query<{
    email: string;
    full_name: string | null;
    email_verified_at: Date | string | null;
  }>(
    `SELECT email, full_name, email_verified_at
       FROM users
      WHERE id = $1 AND deleted_at IS NULL`,
    [input.userId],
  );
  const row = user.rows[0];
  if (!row) {
    // Sin fila no hay a quién avisar; respuesta genérica (no filtra estado).
    return { alreadyVerified: false };
  }
  if (row.email_verified_at != null) return { alreadyVerified: true };

  const client = await pool.connect();
  let issued: { plaintext: string; tokenId: string } | null = null;
  try {
    await client.query("BEGIN");
    const token = await issueUserToken({
      userId: input.userId,
      purpose: "email_verify",
      client,
      clock,
    });
    if (token.ok) issued = { plaintext: token.plaintext, tokenId: token.tokenId };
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

  if (!issued) return { alreadyVerified: false };

  try {
    const sent = await emailPort.send({
      template: "cuenta.email_verify",
      to: row.email,
      variables: {
        fullName: row.full_name ?? "",
        verifyUrl: verifyEmailUrl(issued.plaintext),
        expiresInHours: 24,
      },
      correlationId,
      idempotencyKey: `email_verify:${input.userId}:${issued.tokenId}`,
    });
    if (!sent.ok) logInternal("verify_resend_email_not_sent", sent.code);
  } catch (error) {
    logInternal("verify_resend_email_failed", error);
  }

  logSecurityEvent({
    type: "email_verify_resend",
    correlationId,
    userId: input.userId,
    ip: input.ip,
  });
  logSecurityEvent({
    type: "email_verify_issued",
    correlationId,
    userId: input.userId,
    ip: input.ip,
  });
  return { alreadyVerified: false };
}
