import "server-only";
import type { PoolClient } from "pg";
import {
  GOOGLE_EMAIL_MISMATCH,
  OAUTH_FAILED,
  UNAUTHENTICATED,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { insertAudit } from "../../../lib/audit/insert-audit";
import { logSecurityEvent } from "../../../lib/account/security-log";
import { revokeAllSessions } from "../../../lib/session/revoke-all-sessions";
import { rotateSessionInTransaction } from "../../../lib/session/rotate-session";
import {
  isSessionRole,
  type Clock,
  type SessionRole,
} from "../../../lib/session/types";
import { safeReturnTo } from "../../../lib/auth/google/authorize-url";
import type {
  CompleteGoogleAuthInput,
  CompleteGoogleAuthResult,
} from "./google-auth-store";
import {
  findIdentityByUser,
  insertIdentity,
  normalizeEmail,
  selectUserById,
  touchLogin,
  type IdentityRow,
  type UserRow,
} from "./google-auth-store";

/**
 * Flujos de identidad Google (AC-LINK-1..4). Reciben la TX ya abierta con los
 * locks consultivos tomados y solo deciden qué hacer con la fila encontrada.
 */

function roleOf(user: UserRow): SessionRole {
  return isSessionRole(user.role) ? user.role : "customer";
}

function isActive(user: UserRow | null): user is UserRow {
  return (
    user !== null &&
    user.deleted_at == null &&
    user.anonymized_at == null &&
    user.status === "active"
  );
}

export function logCallbackFailure(
  reason: string,
  ip: string | null,
  userId: string | null,
  correlationIdInput?: string | null,
): void {
  const correlationId = correlationIdInput ?? newCorrelationId();
  console.info(
    JSON.stringify({
      level: "security",
      type: "oauth_callback_failed",
      reason,
      correlationId,
      userId,
      ip,
      at: new Date().toISOString(),
    }),
  );
  logSecurityEvent({
    type: "oauth_callback_failed",
    correlationId,
    userId,
    ip,
    outcome: "denied",
  });
}

async function audit(
  client: PoolClient,
  input: {
    actorUserId: string | null;
    action: string;
    entityType: string;
    entityId: string | null;
    before?: unknown;
    after?: unknown;
    ip: string | null;
    correlationId?: string | null;
  },
): Promise<void> {
  await insertAudit(client, {
    actorType: input.actorUserId ? "user" : "system",
    actorUserId: input.actorUserId,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    before: input.before,
    after: input.after,
    ip: input.ip,
    correlationId: input.correlationId ?? null,
  });
}

/** Login de una identidad ya existente; no re-vincula por correo (AC-LINK-1). */
export async function loginExistingIdentity(
  client: PoolClient,
  identity: IdentityRow,
  input: CompleteGoogleAuthInput,
  clock: Clock,
): Promise<CompleteGoogleAuthResult> {
  const user = await selectUserById(client, identity.user_id);
  if (!isActive(user)) {
    logCallbackFailure("identity_user_inactive", input.ip, identity.user_id, input.correlationId ?? null);
    throw new BusinessError(OAUTH_FAILED);
  }

  if (input.intent === "link" && input.sessionUserId !== user.id) {
    logCallbackFailure("identity_owned_by_other_user", input.ip, user.id, input.correlationId ?? null);
    throw new BusinessError(OAUTH_FAILED);
  }

  const emailChanged =
    normalizeEmail(identity.email_at_provider) !== normalizeEmail(input.claims.email);
  const verifiedChanged = identity.email_verified !== input.claims.emailVerified;
  if (emailChanged || verifiedChanged) {
    await client.query(
      `UPDATE user_identities
          SET email_at_provider = $1, email_verified = $2
        WHERE id = $3`,
      [input.claims.email, input.claims.emailVerified, identity.id],
    );
    await audit(client, {
      actorUserId: user.id,
      action: "auth.google.linked",
      entityType: "user_identity",
      entityId: identity.id,
      before: { emailVerified: identity.email_verified },
      after: { emailVerified: input.claims.emailVerified },
      ip: input.ip,
      correlationId: input.correlationId ?? null,
    });
  }

  if (input.intent === "link") {
    return {
      userId: user.id,
      role: roleOf(user),
      setCookie: null,
      redirectTo: "/cuenta/ajustes",
    };
  }

  const rotated = await rotateSessionInTransaction({
    userId: user.id,
    role: roleOf(user),
    existingToken: input.existingToken,
    client,
    clock,
  });
  await touchLogin(client, user.id, clock);
  await audit(client, {
    actorUserId: user.id,
    action: "oauth_login",
    entityType: "user",
    entityId: user.id,
    after: { provider: "google" },
    ip: input.ip,
    correlationId: input.correlationId ?? null,
  });
  return {
    userId: user.id,
    role: roleOf(user),
    setCookie: rotated.setCookie,
    redirectTo: safeReturnTo(input.returnTo, "/cuenta"),
  };
}

export async function linkToSessionUser(
  client: PoolClient,
  input: CompleteGoogleAuthInput,
): Promise<CompleteGoogleAuthResult> {
  const sessionUserId = input.sessionUserId;
  if (!sessionUserId) {
    logCallbackFailure("link_without_session", input.ip, null, input.correlationId ?? null);
    throw new BusinessError(UNAUTHENTICATED);
  }
  const user = await selectUserById(client, sessionUserId);
  if (!isActive(user)) {
    logCallbackFailure("link_user_inactive", input.ip, sessionUserId, input.correlationId ?? null);
    throw new BusinessError(OAUTH_FAILED);
  }
  if (
    normalizeEmail(user.email) !== normalizeEmail(input.claims.email) ||
    user.email_verified_at == null
  ) {
    logCallbackFailure("link_email_mismatch", input.ip, user.id, input.correlationId ?? null);
    throw new BusinessError(GOOGLE_EMAIL_MISMATCH);
  }

  const existingForUser = await findIdentityByUser(client, user.id);
  if (existingForUser) {
    if (existingForUser.provider_subject === input.claims.sub) {
      return {
        userId: user.id,
        role: roleOf(user),
        setCookie: null,
        redirectTo: "/cuenta/ajustes",
      };
    }
    logCallbackFailure("user_already_has_identity", input.ip, user.id, input.correlationId ?? null);
    throw new BusinessError(OAUTH_FAILED);
  }

  const identityId = await insertIdentity(client, user.id, input.claims);
  await audit(client, {
    actorUserId: user.id,
    action: "auth.google.linked",
    entityType: "user_identity",
    entityId: identityId,
    after: { provider: "google", emailVerified: true },
    ip: input.ip,
    correlationId: input.correlationId ?? null,
  });
  return {
    userId: user.id,
    role: roleOf(user),
    setCookie: null,
    redirectTo: "/cuenta/ajustes",
  };
}

export async function attachAndLogin(
  client: PoolClient,
  user: UserRow,
  input: CompleteGoogleAuthInput,
  clock: Clock,
): Promise<CompleteGoogleAuthResult> {
  const identityId = await insertIdentity(client, user.id, input.claims);
  await audit(client, {
    actorUserId: user.id,
    action: "auth.google.linked",
    entityType: "user_identity",
    entityId: identityId,
    after: { provider: "google", emailVerified: true },
    ip: input.ip,
    correlationId: input.correlationId ?? null,
  });
  const rotated = await rotateSessionInTransaction({
    userId: user.id,
    role: roleOf(user),
    existingToken: input.existingToken,
    client,
    clock,
  });
  await touchLogin(client, user.id, clock);
  await audit(client, {
    actorUserId: user.id,
    action: "oauth_login",
    entityType: "user",
    entityId: user.id,
    after: { provider: "google" },
    ip: input.ip,
    correlationId: input.correlationId ?? null,
  });
  return {
    userId: user.id,
    role: roleOf(user),
    setCookie: rotated.setCookie,
    redirectTo: safeReturnTo(input.returnTo, "/cuenta"),
  };
}

/**
 * AC-LINK-3 (D-G1): la cuenta local sin verificar se REEMPLAZA. Conserva la
 * fila y sus pedidos, pierde la contraseña, invalida tokens y sesiones y marca
 * el correo como verificado por Google. No se vincula sin ese reemplazo.
 */
export async function replaceUnverifiedAndLogin(
  client: PoolClient,
  user: UserRow,
  input: CompleteGoogleAuthInput,
  clock: Clock,
): Promise<CompleteGoogleAuthResult> {
  const now = clock.now();
  await client.query(
    `UPDATE user_tokens
        SET invalidated_at = $1
      WHERE user_id = $2
        AND consumed_at IS NULL
        AND invalidated_at IS NULL`,
    [now.toISOString(), user.id],
  );
  await revokeAllSessions(user.id, { client, clock });
  await client.query(
    `UPDATE users
        SET password_hash = NULL,
            email_verified_at = COALESCE(email_verified_at, $1),
            full_name = COALESCE(full_name, $2),
            updated_at = now()
      WHERE id = $3`,
    [now.toISOString(), input.claims.name, user.id],
  );
  const identityId = await insertIdentity(client, user.id, input.claims);
  await audit(client, {
    actorUserId: user.id,
    action: "auth.google.replaced",
    entityType: "user",
    entityId: user.id,
    before: { emailVerified: false, hadPassword: true },
    after: { emailVerified: true, hadPassword: false, identityId },
    ip: input.ip,
    correlationId: input.correlationId ?? null,
  });
  const rotated = await rotateSessionInTransaction({
    userId: user.id,
    role: roleOf(user),
    existingToken: input.existingToken,
    client,
    clock,
  });
  await touchLogin(client, user.id, clock);
  await audit(client, {
    actorUserId: user.id,
    action: "oauth_login",
    entityType: "user",
    entityId: user.id,
    after: { provider: "google" },
    ip: input.ip,
    correlationId: input.correlationId ?? null,
  });
  return {
    userId: user.id,
    role: roleOf(user),
    setCookie: rotated.setCookie,
    redirectTo: safeReturnTo(input.returnTo, "/cuenta"),
  };
}

export async function registerAndLogin(
  client: PoolClient,
  input: CompleteGoogleAuthInput,
  clock: Clock,
): Promise<CompleteGoogleAuthResult> {
  const now = clock.now();
  const inserted = await client.query<{ id: string; role: string }>(
    `INSERT INTO users
       (email, password_hash, full_name, phone, role, status, email_verified_at)
     VALUES ($1, NULL, $2, NULL, 'customer', 'active', $3)
     ON CONFLICT (email) WHERE deleted_at IS NULL DO NOTHING
     RETURNING id, role`,
    [normalizeEmail(input.claims.email), input.claims.name, now.toISOString()],
  );
  const created = inserted.rows[0];
  if (!created) {
    // Carrera perdida: el alta es de otra identidad. AC-LINK-7 la rechaza.
    logCallbackFailure("registration_race_lost", input.ip, null, input.correlationId ?? null);
    throw new BusinessError(OAUTH_FAILED);
  }
  const identityId = await insertIdentity(client, created.id, input.claims);
  await audit(client, {
    actorUserId: created.id,
    action: "auth.google.registered",
    entityType: "user",
    entityId: created.id,
    after: { provider: "google", emailVerified: true, identityId },
    ip: input.ip,
    correlationId: input.correlationId ?? null,
  });
  const rotated = await rotateSessionInTransaction({
    userId: created.id,
    role: isSessionRole(created.role) ? created.role : "customer",
    existingToken: input.existingToken,
    client,
    clock,
  });
  await touchLogin(client, created.id, clock);
  await audit(client, {
    actorUserId: created.id,
    action: "oauth_login",
    entityType: "user",
    entityId: created.id,
    after: { provider: "google" },
    ip: input.ip,
    correlationId: input.correlationId ?? null,
  });
  return {
    userId: created.id,
    role: isSessionRole(created.role) ? created.role : "customer",
    setCookie: rotated.setCookie,
    redirectTo: safeReturnTo(input.returnTo, "/cuenta"),
  };
}
