import "server-only";
import type { Pool } from "pg";
import {
  CURRENT_PASSWORD_INVALID,
  GOOGLE_EMAIL_NOT_VERIFIED,
  LAST_AUTH_METHOD,
  OAUTH_FAILED,
  RATE_LIMITED,
  RESOURCE_NOT_FOUND,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { verifyPassword } from "../../../lib/auth/password";
import { getPool } from "../../../lib/db/pool";
import { insertAudit } from "../../../lib/audit/insert-audit";
import { logSecurityEvent } from "../../../lib/account/security-log";
import {
  checkGoogleRateLimit,
  googleUnlinkUserSpec,
} from "../../../lib/auth/google/rate-limit";
import { revokeAllSessionsExcept } from "../../../lib/session/revoke-all-sessions";
import { systemClock, type Clock } from "../../../lib/session/types";
import { assertGoogleRegistrationAllowed } from "./google-registration-edge";
import type {
  CompleteGoogleAuthInput,
  CompleteGoogleAuthResult,
  GoogleClaims,
} from "./google-auth-store";
import {
  findIdentityBySubject,
  findIdentityByUser,
  inTransaction,
  lockFlowKeys,
  normalizeEmail,
  selectUserByEmail,
} from "./google-auth-store";
import {
  attachAndLogin,
  linkToSessionUser,
  logCallbackFailure,
  loginExistingIdentity,
  registerAndLogin,
  replaceUnverifiedAndLogin,
} from "./google-auth-flows";

/**
 * Casos de uso de Google (AC-LINK/SES). Todo corre en una TX con locks
 * consultivos por `sub` y correo: 5 callbacks simultáneos del mismo subject
 * terminan en un usuario y una identidad (AC-LINK-7). La persistencia vive en
 * `google-auth-store.ts` y los flujos en `google-auth-flows.ts`.
 */
export type {
  CompleteGoogleAuthInput,
  CompleteGoogleAuthResult,
  GoogleClaims,
} from "./google-auth-store";

export type CompleteGoogleAuthDeps = {
  pool?: Pool;
  clock?: Clock;
};

export async function completeGoogleAuth(
  input: CompleteGoogleAuthInput,
  deps: CompleteGoogleAuthDeps = {},
): Promise<CompleteGoogleAuthResult> {
  if (!input.claims.emailVerified) {
    throw new BusinessError(GOOGLE_EMAIL_NOT_VERIFIED);
  }
  const claims: GoogleClaims = {
    ...input.claims,
    email: normalizeEmail(input.claims.email),
  };
  const pool = deps.pool ?? getPool();
  const clock = deps.clock ?? systemClock;
  const normalizedInput: CompleteGoogleAuthInput = { ...input, claims };

  // Alta: el borde se evalúa ANTES de la TX para que el evento de deny persista
  // aunque la TX se revierta. Solo aplica si el correo no tiene cuenta.
  if (input.intent === "login") {
    const existing = await pool.query<{ id: string }>(
      `SELECT id FROM users
        WHERE lower(email::text) = lower($1) AND deleted_at IS NULL
        LIMIT 1`,
      [claims.email],
    );
    if (existing.rowCount === 0) {
      await assertGoogleRegistrationAllowed(pool, {
        email: claims.email,
        ip: input.ip,
        now: clock.now(),
      });
    }
  }

  return inTransaction(pool, async (client) => {
    await lockFlowKeys(client, claims);

    const identity = await findIdentityBySubject(client, claims.sub);
    if (identity) {
      return loginExistingIdentity(client, identity, normalizedInput, clock);
    }

    if (input.intent === "link") {
      return linkToSessionUser(client, normalizedInput);
    }

    const user = await selectUserByEmail(client, claims.email);
    if (
      user !== null &&
      (user.deleted_at != null ||
        user.anonymized_at != null ||
        user.status !== "active")
    ) {
      logCallbackFailure("user_inactive", input.ip, user.id, input.correlationId ?? null);
      throw new BusinessError(OAUTH_FAILED);
    }
    if (user === null) {
      // El pre-chequeo ya validó el borde de alta; si otra TX creó la cuenta
      // entre medio, el callback concurrente la resuelve como login.
      return registerAndLogin(client, normalizedInput, clock);
    }
    if (user.email_verified_at != null) {
      return attachAndLogin(client, user, normalizedInput, clock);
    }
    return replaceUnverifiedAndLogin(client, user, normalizedInput, clock);
  }).catch((error: unknown) => {
    // UNIQUE (provider, subject) / (user_id, provider) como red de seguridad:
    // dos identities distintas reclamando el mismo correo ⇒ OAUTH_FAILED.
    if (
      typeof error === "object" &&
      error !== null &&
      (error as { code?: unknown }).code === "23505"
    ) {
      logCallbackFailure("identity_unique_conflict", input.ip, null, input.correlationId ?? null);
      throw new BusinessError(OAUTH_FAILED);
    }
    throw error;
  });
}

export type UnlinkGoogleInput = {
  userId: string;
  currentPassword: string;
  keepTokenHash: Buffer;
  ip: string | null;
  correlationId?: string | null;
};

export type UnlinkGoogleDeps = {
  pool?: Pool;
  clock?: Clock;
  verifyPasswordFn?: typeof verifyPassword;
};

/**
 * AC-SES-2: desvincular exige otro método (hash), confirma la contraseña
 * actual y revoca las demás sesiones. Si es el único método ⇒ LAST_AUTH_METHOD
 * sin borrar nada.
 */
export async function unlinkGoogle(
  input: UnlinkGoogleInput,
  deps: UnlinkGoogleDeps = {},
): Promise<void> {
  const pool = deps.pool ?? getPool();
  const clock = deps.clock ?? systemClock;
  const verify = deps.verifyPasswordFn ?? verifyPassword;

  const rate = checkGoogleRateLimit(googleUnlinkUserSpec(input.userId), clock);
  if (!rate.allowed) {
    throw new BusinessError(
      RATE_LIMITED,
      undefined,
      undefined,
      undefined,
      rate.retryAfterSec,
    );
  }

  const current = await pool.query<{ password_hash: string | null }>(
    `SELECT password_hash FROM users WHERE id = $1 AND deleted_at IS NULL`,
    [input.userId],
  );
  const currentHash = current.rows[0]?.password_hash;
  if (!currentHash) throw new BusinessError(LAST_AUTH_METHOD);

  if (!(await verify(input.currentPassword, currentHash))) {
    logSecurityEvent({
      type: "authz_denied",
      correlationId: input.correlationId ?? newCorrelationId(),
      userId: input.userId,
      ip: input.ip,
      outcome: "denied",
    });
    throw new BusinessError(CURRENT_PASSWORD_INVALID);
  }

  await inTransaction(pool, async (client) => {
    const identity = await findIdentityByUser(client, input.userId);
    if (!identity) throw new BusinessError(RESOURCE_NOT_FOUND);
    const deleted = await client.query(
      `DELETE FROM user_identities WHERE id = $1 AND user_id = $2`,
      [identity.id, input.userId],
    );
    if ((deleted.rowCount ?? 0) !== 1) throw new BusinessError(RESOURCE_NOT_FOUND);
    await revokeAllSessionsExcept(input.userId, input.keepTokenHash, {
      client,
      clock,
    });
    await insertAudit(client, {
      actorType: "user",
      actorUserId: input.userId,
      action: "auth.google.unlinked",
      entityType: "user_identity",
      entityId: identity.id,
      before: { provider: "google" },
      ip: input.ip,
      correlationId: input.correlationId ?? null,
    });
  });

  logSecurityEvent({
    type: "google_unlinked",
    correlationId: input.correlationId ?? newCorrelationId(),
    userId: input.userId,
    ip: input.ip,
  });
}
