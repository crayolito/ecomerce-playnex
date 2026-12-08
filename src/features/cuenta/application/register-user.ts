import "server-only";
import type { Pool } from "pg";
import { hashPassword } from "../../../lib/auth/password";
import { RATE_LIMITED } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { newCorrelationId } from "../../../lib/errors/correlation";
import {
  checkRateLimits,
  registerEmailSpec,
  registerIpSpec,
} from "../../../lib/account/rate-limit-keys";
import { logSecurityEvent } from "../../../lib/account/security-log";
import { forgotPasswordUrl, loginUrl, verifyEmailUrl } from "../../../lib/account/links";
import { issueUserToken } from "../../../lib/account/tokens/issue-user-token";
import { getPool } from "../../../lib/db/pool";
import { systemClock, type Clock } from "../../../lib/session/types";
import {
  assertRegistrationAllowed,
  recordRegistrationFacts,
} from "../../antifraud/application/assert-registration-allowed";
import type { TransactionalEmailMessage, TransactionalEmailPort } from "../../checkout/lib/email/transactional-email";
import type { CaptchaPort } from "../../checkout/lib/ports";
import { getCaptchaPort } from "../lib/captcha";
import { getTransactionalEmailPort } from "../lib/email";

export type RegisterUserInput = {
  fullName: string;
  email: string;
  phone: string | null;
  password: string;
  turnstileToken: string;
  /** IP ya resuelta por `resolveClientIp`; null si no hay IP confiable. */
  ip: string | null;
  fingerprintHeader: string | null;
};

export type RegisterUserDeps = {
  pool?: Pool;
  captcha?: CaptchaPort;
  emailPort?: TransactionalEmailPort;
  clock?: Clock;
  hashPasswordFn?: typeof hashPassword;
};

export type RegisterUserResult = {
  outcome: "new" | "existing";
  userId: string;
};

type ExistingUserRow = { id: string; full_name: string | null };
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
 * Caso de uso de registro (AC-G1…G8, AC-A11).
 *
 * Orden no negociable: rate limit → Turnstile → `assertRegistrationAllowed`
 * → Argon2 → TX → COMMIT → `recordRegistrationFacts` → correo post-commit.
 * Ambas ramas (alta nueva / correo existente) recorren los MISMOS pasos y
 * devuelven el mismo resultado observable: quien llama responde `{ ok: true }`
 * sin cookie, sin distinguir existencia.
 */
export async function registerUser(
  input: RegisterUserInput,
  deps: RegisterUserDeps = {},
): Promise<RegisterUserResult> {
  const correlationId = newCorrelationId();
  const pool = deps.pool ?? getPool();
  const clock = deps.clock ?? systemClock;
  const captcha = deps.captcha ?? getCaptchaPort();
  const emailPort = deps.emailPort ?? getTransactionalEmailPort();
  const hash = deps.hashPasswordFn ?? hashPassword;

  const rate = checkRateLimits(
    [registerIpSpec(input.ip), registerEmailSpec(input.email)],
    clock,
  );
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

  // Antifraude ANTES de Argon2 y del INSERT: un deny no cuesta hashing ni fila.
  const edge = await assertRegistrationAllowed(pool, {
    email: input.email,
    ip: input.ip,
    fingerprintHeader: input.fingerprintHeader,
  });

  // Mismo trabajo en ambas ramas: se hashea siempre (la rama existente
  // descarta el hash y solo conserva el costo de CPU Argon2id, AC-A11).
  const passwordHash = await hash(input.password);

  const client = await pool.connect();
  let result: RegisterUserResult;
  let verificationToken: { plaintext: string; tokenId: string } | null = null;
  let fullNameForEmail = input.fullName;

  try {
    await client.query("BEGIN");
    const found = await client.query<ExistingUserRow>(
      `SELECT id, full_name FROM users
        WHERE lower(email::text) = lower($1) AND deleted_at IS NULL
        FOR UPDATE`,
      [input.email],
    );

    if (found.rows[0]) {
      result = { outcome: "existing", userId: found.rows[0].id };
      fullNameForEmail = found.rows[0].full_name ?? input.fullName;
    } else {
      const inserted = await client.query<ExistingUserRow>(
        `INSERT INTO users (email, password_hash, full_name, phone, role, status)
         VALUES ($1, $2, $3, $4, 'customer', 'active')
         ON CONFLICT (email) WHERE deleted_at IS NULL DO NOTHING
         RETURNING id, full_name`,
        [input.email, passwordHash, input.fullName, input.phone],
      );

      const created = inserted.rows[0];
      if (created) {
        const token = await issueUserToken({
          userId: created.id,
          purpose: "email_verify",
          client,
          clock,
        });
        if (!token.ok) {
          throw new Error("registerUser: usuario recién creado no elegible para token");
        }
        verificationToken = { plaintext: token.plaintext, tokenId: token.tokenId };
        result = { outcome: "new", userId: created.id };
        fullNameForEmail = created.full_name ?? input.fullName;
      } else {
        // Carrera perdida contra otro alta del mismo correo: rama genérica.
        const again = await client.query<ExistingUserRow>(
          `SELECT id, full_name FROM users
            WHERE lower(email::text) = lower($1) AND deleted_at IS NULL
            FOR UPDATE`,
          [input.email],
        );
        const row = again.rows[0];
        if (!row) throw new Error("registerUser: alta perdida sin fila existente");
        result = { outcome: "existing", userId: row.id };
        fullNameForEmail = row.full_name ?? input.fullName;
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

  try {
    await recordRegistrationFacts(pool, {
      userId: result.userId,
      ip: input.ip,
      fingerprintHash: edge.fingerprintHash,
    });
  } catch (error) {
    logInternal("register_record_facts_failed", error);
  }

  const message: TransactionalEmailMessage & { correlationId: string; idempotencyKey: string } =
    verificationToken
      ? {
          template: "cuenta.email_verify",
          to: input.email,
          variables: {
            fullName: fullNameForEmail,
            verifyUrl: verifyEmailUrl(verificationToken.plaintext),
            expiresInHours: 24,
          },
          correlationId,
          idempotencyKey: `email_verify:${result.userId}:${verificationToken.tokenId}`,
        }
      : {
          template: "cuenta.account_exists",
          to: input.email,
          variables: {
            fullName: fullNameForEmail,
            loginUrl: loginUrl(),
            forgotUrl: forgotPasswordUrl(),
          },
          correlationId,
          idempotencyKey: `account_exists:${result.userId}:${correlationId}`,
        };

  try {
    const sent = await emailPort.send(message);
    if (!sent.ok) logInternal("register_email_not_sent", sent.code);
  } catch (error) {
    logInternal("register_email_failed", error);
  }

  logSecurityEvent({
    type: result.outcome === "new" ? "register_new" : "register_existing",
    correlationId,
    userId: result.userId,
    ip: input.ip,
  });
  if (verificationToken) {
    logSecurityEvent({
      type: "email_verify_issued",
      correlationId,
      userId: result.userId,
      ip: input.ip,
    });
  }

  return result;
}
