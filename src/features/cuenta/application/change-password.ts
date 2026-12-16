import "server-only";
import type { Pool } from "pg";
import { hashPassword, verifyPassword } from "../../../lib/auth/password";
import {
  CURRENT_PASSWORD_INVALID,
  PASSWORD_NOT_SET,
  PASSWORD_POLICY_VIOLATION,
  RATE_LIMITED,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { validatePassword } from "../../../lib/account/password-policy";
import {
  checkRateLimits,
  passwordChangeUserSpec,
} from "../../../lib/account/rate-limit-keys";
import { logSecurityEvent } from "../../../lib/account/security-log";
import { getPool } from "../../../lib/db/pool";
import { revokeAllSessionsExcept } from "../../../lib/session/revoke-all-sessions";
import { systemClock, type Clock } from "../../../lib/session/types";

export type ChangePasswordDeps = {
  pool?: Pool;
  clock?: Clock;
  hashPasswordFn?: typeof hashPassword;
  verifyPasswordFn?: typeof verifyPassword;
};

/**
 * Cambio de contraseña desde `/cuenta/ajustes` (AC-P9, D6): exige la actual,
 * revoca todas las sesiones MENOS la que está ejecutando el cambio.
 * Argon2 (verificación + hash) corre fuera de la TX de escritura.
 */
export async function changePassword(
  input: {
    userId: string;
    currentPassword: string;
    newPassword: string;
    keepTokenHash: Buffer;
    ip: string | null;
    correlationId?: string | null;
  },
  deps: ChangePasswordDeps = {},
): Promise<void> {
  const correlationId = input.correlationId ?? newCorrelationId();
  const pool = deps.pool ?? getPool();
  const clock = deps.clock ?? systemClock;
  const hash = deps.hashPasswordFn ?? hashPassword;
  const verify = deps.verifyPasswordFn ?? verifyPassword;

  const rate = checkRateLimits([passwordChangeUserSpec(input.userId)], clock);
  if (!rate.allowed) {
    logSecurityEvent({ type: "rate_limited", correlationId, userId: input.userId, ip: input.ip, outcome: "denied" });
    throw new BusinessError(RATE_LIMITED);
  }

  const policy = validatePassword(input.newPassword);
  if (!policy.ok) {
    throw new BusinessError(PASSWORD_POLICY_VIOLATION, undefined, correlationId, {
      password: policy.codes,
    });
  }

  const current = await pool.query<{ password_hash: string | null }>(
    `SELECT password_hash FROM users WHERE id = $1 AND deleted_at IS NULL`,
    [input.userId],
  );
  const currentHash = current.rows[0]?.password_hash;
  // AC-REC-4: una cuenta solo-Google no "falla la actual"; no tiene contraseña.
  if (!currentHash) throw new BusinessError(PASSWORD_NOT_SET);

  if (!(await verify(input.currentPassword, currentHash))) {
    logSecurityEvent({ type: "authz_denied", correlationId, userId: input.userId, ip: input.ip, outcome: "denied" });
    throw new BusinessError(CURRENT_PASSWORD_INVALID, undefined, correlationId);
  }

  const passwordHash = await hash(input.newPassword);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2`,
      [passwordHash, input.userId],
    );
    await revokeAllSessionsExcept(input.userId, input.keepTokenHash, { client, clock });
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
    type: "password_changed",
    correlationId,
    userId: input.userId,
    ip: input.ip,
  });
}
