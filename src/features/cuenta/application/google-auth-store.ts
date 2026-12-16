import "server-only";
import type { Pool, PoolClient } from "pg";
import { OAUTH_FAILED } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { Clock, SessionRole } from "../../../lib/session/types";
import type { SessionCookieFlags } from "../../../lib/session/cookie-options";
import type { OAuthIntent } from "../../../lib/auth/google/authorize-url";

export type GoogleClaims = {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
};

export type CompleteGoogleAuthInput = {
  claims: GoogleClaims;
  intent: OAuthIntent;
  /** Sesión viva para intent=link; para login se revoca si existe. */
  sessionUserId: string | null;
  existingToken: string | null;
  ip: string | null;
  returnTo: string | null;
  correlationId?: string | null;
};

export type CompleteGoogleAuthResult = {
  userId: string;
  role: SessionRole;
  /** null en link: la sesión actual no se rota (AC-LINK-6). */
  setCookie: SessionCookieFlags | null;
  redirectTo: string;
};

/**
 * Persistencia y primitivas transaccionales del flujo Google (AC-LINK-7).
 * Vive aparte de `google-auth.ts` para que los casos de uso no mezclen SQL con
 * la decisión de negocio. Todo corre dentro de la TX abierta por el caller.
 */
export type UserRow = {
  id: string;
  email: string;
  password_hash: string | null;
  role: string;
  status: string;
  full_name: string | null;
  email_verified_at: Date | string | null;
  anonymized_at: Date | string | null;
  deleted_at: Date | string | null;
};

export type IdentityRow = {
  id: string;
  user_id: string;
  provider_subject: string;
  email_at_provider: string;
  email_verified: boolean;
};

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function inTransaction<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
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
}

/**
 * Locks consultivos por `sub` y correo normalizado: serializan callbacks
 * concurrentes del mismo sujeto o del mismo correo (AC-LINK-7).
 */
export async function lockFlowKeys(
  client: PoolClient,
  input: { sub: string; email: string },
): Promise<void> {
  await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
    `google:sub:${input.sub}`,
  ]);
  await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
    `google:email:${input.email}`,
  ]);
}

export async function findIdentityBySubject(
  client: PoolClient,
  sub: string,
): Promise<IdentityRow | null> {
  const res = await client.query<IdentityRow>(
    `SELECT id, user_id, provider_subject, email_at_provider::text AS email_at_provider, email_verified
       FROM user_identities
      WHERE provider = 'google' AND provider_subject = $1
      FOR UPDATE`,
    [sub],
  );
  return res.rows[0] ?? null;
}

export async function findIdentityByUser(
  client: PoolClient,
  userId: string,
): Promise<IdentityRow | null> {
  const res = await client.query<IdentityRow>(
    `SELECT id, user_id, provider_subject, email_at_provider::text AS email_at_provider, email_verified
       FROM user_identities
      WHERE user_id = $1 AND provider = 'google'
      FOR UPDATE`,
    [userId],
  );
  return res.rows[0] ?? null;
}

export async function selectUserById(
  client: PoolClient,
  userId: string,
): Promise<UserRow | null> {
  const res = await client.query<UserRow>(
    `SELECT id, email::text AS email, password_hash, role, status, full_name,
            email_verified_at, anonymized_at, deleted_at
       FROM users
      WHERE id = $1
      FOR UPDATE`,
    [userId],
  );
  return res.rows[0] ?? null;
}

export async function selectUserByEmail(
  client: PoolClient,
  email: string,
): Promise<UserRow | null> {
  const res = await client.query<UserRow>(
    `SELECT id, email::text AS email, password_hash, role, status, full_name,
            email_verified_at, anonymized_at, deleted_at
       FROM users
      WHERE lower(email::text) = lower($1) AND deleted_at IS NULL
      FOR UPDATE`,
    [email],
  );
  return res.rows[0] ?? null;
}

export async function insertIdentity(
  client: PoolClient,
  userId: string,
  claims: GoogleClaims,
): Promise<string> {
  const res = await client.query<{ id: string }>(
    `INSERT INTO user_identities
       (user_id, provider, provider_subject, email_at_provider, email_verified)
     VALUES ($1, 'google', $2, $3, $4)
     RETURNING id`,
    [userId, claims.sub, claims.email, claims.emailVerified],
  );
  const id = res.rows[0]?.id;
  if (!id) throw new BusinessError(OAUTH_FAILED);
  return id;
}

export async function touchLogin(client: PoolClient, userId: string, clock: Clock): Promise<void> {
  await client.query(`UPDATE users SET last_login_at = $1 WHERE id = $2`, [
    clock.now().toISOString(),
    userId,
  ]);
}
