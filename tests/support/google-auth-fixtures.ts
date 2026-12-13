/**
 * Fixtures compartidas de los flujos Google (AC-LINK/AC-SES/AC-OAUTH).
 * Cada archivo de test usa su propia base dedicada (`playnex_google_*_test`)
 * y un rango de IPs distinto para que corran en paralelo sin colisiones.
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import {
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { bootstrapGoogleTestDb } from "./google-test-db.ts";
import type { GoogleClaims } from "../../src/features/cuenta/application/google-auth.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";

export const CLOCK = { now: () => new Date("2026-12-12T10:00:00.000Z") };

export function skipIfGated(t: { skip: (reason: string) => void }): boolean {
  if (!isHappyPathAvailable()) {
    console.log("GOOGLE_PG_GATED: sin playnex_test — P3.");
    t.skip("playnex_test no disponible");
    return true;
  }
  return false;
}

/** Pool perezoso sobre una base dedicada; el caller lo cierra en `after`. */
export function googlePoolFactory(dbName: string): () => Promise<Pool> {
  let sharedPool: Pool | null = null;
  return async () => {
    if (!sharedPool) {
      assert.ok(resolveTestDatabaseUrl());
      const url = await bootstrapGoogleTestDb(dbName);
      sharedPool = await openHarnessPool(url);
    }
    return sharedPool;
  };
}

let ipCounter = 0;
/** IPs únicas por proceso dentro del rango 198.<base>.x.x reservado a tests. */
export function nextIp(base: number): string {
  ipCounter += 1;
  return `198.${base}.${Math.floor(ipCounter / 254) % 254}.${(ipCounter % 254) + 1}`;
}

export function claims(overrides: Partial<GoogleClaims> = {}): GoogleClaims {
  return {
    sub: `google-sub-${randomUUID()}`,
    email: `google-${randomUUID()}@test.local`,
    emailVerified: true,
    name: "Cuenta Google",
    ...overrides,
  };
}

export async function insertUser(
  pool: Pool,
  opts: {
    email?: string;
    passwordHash?: string | null;
    verified?: boolean;
    status?: string;
    fullName?: string | null;
  } = {},
): Promise<{ id: string; email: string }> {
  const email = opts.email ?? `local-${randomUUID()}@test.local`;
  const res = await pool.query<{ id: string; email: string }>(
    `INSERT INTO users (email, password_hash, full_name, email_verified_at, status)
     VALUES ($1, $2, $5, $3, $4)
     RETURNING id, email::text AS email`,
    [
      email,
      opts.passwordHash === undefined ? "fixture-hash" : opts.passwordHash,
      opts.verified === false ? null : CLOCK.now().toISOString(),
      opts.status ?? "active",
      opts.fullName === undefined ? "Fixture Google" : opts.fullName,
    ],
  );
  return res.rows[0];
}

export async function insertIdentity(
  pool: Pool,
  userId: string,
  sub: string,
  email: string,
): Promise<void> {
  await pool.query(
    `INSERT INTO user_identities (user_id, provider, provider_subject, email_at_provider, email_verified)
     VALUES ($1, 'google', $2, $3, true)`,
    [userId, sub, email],
  );
}

export async function insertSession(pool: Pool, userId: string): Promise<Buffer> {
  const hash = randomBytes(32);
  await pool.query(
    `INSERT INTO sessions (user_id, token_hash, expires_at)
     VALUES ($1, $2, now() + interval '1 day')`,
    [userId, hash],
  );
  return hash;
}

export async function cleanup(pool: Pool, userIds: string[]): Promise<void> {
  if (userIds.length === 0) return;
  await pool.query(`DELETE FROM user_identities WHERE user_id = ANY($1::uuid[])`, [userIds]);
  await pool.query(`DELETE FROM sessions WHERE user_id = ANY($1::uuid[])`, [userIds]);
  await pool.query(`DELETE FROM user_tokens WHERE user_id = ANY($1::uuid[])`, [userIds]);
}

export async function auditActions(pool: Pool, userId: string): Promise<string[]> {
  const res = await pool.query<{ action: string }>(
    `SELECT action FROM audit_log
      WHERE actor_user_id = $1 AND (action LIKE 'auth.google.%' OR action LIKE 'oauth_%')`,
    [userId],
  );
  return res.rows.map((row) => row.action);
}

export function expectBusinessCode(code: string) {
  return (error: unknown): boolean =>
    error instanceof BusinessError && error.code === code;
}
