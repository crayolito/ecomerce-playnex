/**
 * S4 (hardening-datos) — lockout persistente en Postgres:
 * - esquema `auth_attempt_failures`, purga de 24 h y ausencia de PII;
 * - dos instancias de `PostgresAttemptStore` sobre la misma BD (reinicio/proceso);
 * - concurrencia sin pérdida de filas y umbral respetado;
 * - REAUTH_LOCKED con el store Postgres por defecto y fallo cerrado si la BD falla.
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import {
  PAYMENT_CONFIG_UNAVAILABLE,
  REAUTH_FAILED,
  REAUTH_LOCKED,
} from "../../src/lib/errors/codes.ts";
import { hashPassword } from "../../src/lib/auth/password.ts";
import {
  REAUTH_WINDOW_MS,
  createPostgresReauthAttemptStore,
  reauthAttemptKey,
  type ReauthAttemptStore,
} from "../../src/lib/auth/reauth.ts";
import {
  PostgresAttemptStore,
  hashAttemptKey,
  type AttemptPolicy,
} from "../../src/lib/auth/attempt-store.ts";
import { requestPaymentConfigReauth } from "../../src/features/admin/application/payment-config-reauth.ts";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import type { SecurityEvent } from "../../src/lib/log/security-event.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const MIGRATION = "db/migrations/0034_hardening_datos_auth_attempts.sql";
const POLICY: AttemptPolicy = { maxAttempts: 5, windowMs: REAUTH_WINDOW_MS };

const available = isHappyPathAvailable();
const dbTest = available ? test : test.skip;
let sharedPool: Pool | null = null;

function clockAt(iso: string) {
  let current = new Date(iso);
  return {
    now: () => current,
    advance: (ms: number) => {
      current = new Date(current.getTime() + ms);
    },
  };
}

async function testPool(): Promise<Pool> {
  if (!sharedPool) {
    const url = resolveTestDatabaseUrl();
    assert.ok(url);
    ensureSchemaOnce(url);
    sharedPool = await openHarnessPool(url);
  }
  return sharedPool;
}

after(async () => {
  if (sharedPool) await sharedPool.end();
});

async function seedAdmin(
  pool: Pool,
  password: string,
): Promise<{ userId: string; sessionId: string }> {
  const passwordHash = await hashPassword(password);
  const user = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role, status)
     VALUES ($1, $2, 'admin', 'active') RETURNING id`,
    [`reauth-persistent-${randomUUID()}@example.com`, passwordHash],
  );
  const userId = user.rows[0]!.id;
  const session = await pool.query<{ id: string }>(
    `INSERT INTO sessions (user_id, token_hash, expires_at, last_seen_at)
     VALUES ($1, $2, now() + interval '1 day', now()) RETURNING id`,
    [userId, randomBytes(32)],
  );
  return { userId, sessionId: session.rows[0]!.id };
}

async function cleanupAdmin(
  pool: Pool,
  userId: string,
  keyHash?: Buffer,
): Promise<void> {
  await pool.query(`DELETE FROM admin_reauth_proofs WHERE user_id = $1`, [userId]);
  await pool.query(`DELETE FROM sessions WHERE user_id = $1`, [userId]);
  await pool.query(`DELETE FROM users WHERE id = $1`, [userId]);
  if (keyHash) {
    await pool.query(`DELETE FROM auth_attempt_failures WHERE key_hash = $1`, [keyHash]);
  }
}

test("S4: migración 0034 es idempotente, aditiva y sin columnas PII", () => {
  const sql = readFileSync(join(root, MIGRATION), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS auth_attempt_failures/);
  assert.match(sql, /\bid\s+bigserial PRIMARY KEY/);
  assert.match(sql, /\bscope\s+text NOT NULL/);
  assert.match(sql, /\bkey_hash\s+bytea NOT NULL/);
  assert.match(sql, /\bfailed_at\s+timestamptz NOT NULL DEFAULT now\(\)/);
  assert.match(sql, /octet_length\(key_hash\)\s*=\s*32/);
  assert.match(sql, /CREATE INDEX IF NOT EXISTS ix_auth_attempt_failures_scope_key_failed_at/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION purge_expired_auth_attempts\(\)/);
  assert.match(sql, /SECURITY DEFINER/);
  assert.match(sql, /SET search_path = public/);
  assert.match(sql, /failed_at < now\(\) - interval '24 hours'/);
  assert.match(sql, /REVOKE ALL ON FUNCTION purge_expired_auth_attempts\(\) FROM PUBLIC/);
  for (const role of ["playnex_app_prod", "playnex_app_qa"]) {
    assert.match(
      sql,
      new RegExp(`GRANT SELECT, INSERT ON TABLE auth_attempt_failures TO ${role}`),
    );
    assert.match(
      sql,
      new RegExp(`REVOKE UPDATE, DELETE, TRUNCATE ON TABLE auth_attempt_failures FROM ${role}`),
    );
    assert.match(
      sql,
      new RegExp(`GRANT EXECUTE ON FUNCTION purge_expired_auth_attempts\\(\\) TO ${role}`),
    );
  }
  assert.match(sql, /-- migrate:down[\s\S]*DESTRUCTIVO/);
});

dbTest("S4: esquema real, sin PII y purga de 24 h idempotente", async () => {
  const pool = await testPool();
  const columns = await pool.query<{ column_name: string }>(
    `SELECT column_name
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'auth_attempt_failures'
      ORDER BY ordinal_position`,
  );
  assert.deepEqual(
    columns.rows.map((row) => row.column_name),
    ["id", "scope", "key_hash", "failed_at"],
  );

  const fn = await pool.query<{ prosecdef: boolean; proconfig: string[] | null }>(
    `SELECT prosecdef, proconfig
       FROM pg_proc
      WHERE proname = 'purge_expired_auth_attempts'`,
  );
  assert.equal(fn.rows.length, 1);
  assert.equal(fn.rows[0]!.prosecdef, true);
  assert.ok(
    (fn.rows[0]!.proconfig ?? []).some((entry) => /search_path=public/.test(entry)),
  );

  await withTestTransaction(pool, async (client) => {
    const scope = `s4-purge-${randomUUID()}`;
    await client.query("SAVEPOINT bad_hash");
    await assert.rejects(
      () =>
        client.query(
          `INSERT INTO auth_attempt_failures (scope, key_hash) VALUES ($1, $2)`,
          [scope, randomBytes(31)],
        ),
      /ck_auth_attempt_failures_key_hash|check constraint/i,
    );
    await client.query("ROLLBACK TO SAVEPOINT bad_hash");

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO auth_attempt_failures (scope, key_hash, failed_at)
       VALUES ($1, $2, now() - interval '25 hours'),
              ($1, $3, now() - interval '30 hours'),
              ($1, $4, now() - interval '23 hours')
       RETURNING id`,
      [scope, randomBytes(32), randomBytes(32), randomBytes(32)],
    );
    const recentId = Number(inserted.rows[2]!.id);

    const first = await client.query<{ n: number }>(
      `SELECT purge_expired_auth_attempts() AS n`,
    );
    assert.ok(first.rows[0]!.n >= 2);
    const remaining = await client.query<{ id: string }>(
      `SELECT id FROM auth_attempt_failures WHERE scope = $1 ORDER BY id`,
      [scope],
    );
    assert.deepEqual(remaining.rows.map((row) => Number(row.id)), [recentId]);

    const second = await client.query<{ n: number }>(
      `SELECT purge_expired_auth_attempts() AS n`,
    );
    assert.equal(second.rows[0]!.n, 0);
  });
});

dbTest("S4: dos instancias de PostgresAttemptStore comparten lockout y ventana", async () => {
  const pool = await testPool();
  const scope = `s4-persist-${randomUUID()}`;
  const keyHash = randomBytes(32);
  const storeA = new PostgresAttemptStore(pool);
  const storeB = new PostgresAttemptStore(pool);
  const t0 = new Date("2026-12-14T12:00:00.000Z");

  try {
    for (let i = 1; i <= 4; i += 1) {
      const result = await storeA.recordFailure({
        scope,
        keyHash,
        now: t0,
        policy: POLICY,
      });
      assert.equal(result.attempts, i);
      assert.equal(result.locked, false);
      assert.equal(result.retryAfterSec, 0);
    }
    assert.deepEqual(
      await storeB.checkLocked({ scope, keyHash, now: t0, policy: POLICY }),
      { locked: false, retryAfterSec: 0 },
    );

    const fifthNow = new Date(t0.getTime() + 120_000);
    const fifth = await storeB.recordFailure({
      scope,
      keyHash,
      now: fifthNow,
      policy: POLICY,
    });
    assert.equal(fifth.attempts, 5);
    assert.equal(fifth.locked, true);
    // oldest = t0; quedan 13 min hasta t0 + 15 min.
    assert.equal(fifth.retryAfterSec, 780);
    assert.deepEqual(
      await storeA.checkLocked({ scope, keyHash, now: fifthNow, policy: POLICY }),
      { locked: true, retryAfterSec: 780 },
    );

    const afterWindow = new Date(t0.getTime() + REAUTH_WINDOW_MS + 1);
    assert.deepEqual(
      await storeB.checkLocked({ scope, keyHash, now: afterWindow, policy: POLICY }),
      { locked: false, retryAfterSec: 0 },
    );
    const fresh = await storeA.recordFailure({
      scope,
      keyHash,
      now: afterWindow,
      policy: POLICY,
    });
    // El 5.º fallo (t0 + 2 min) sigue dentro de la ventana; los 4 de t0 expiraron.
    assert.equal(fresh.attempts, 2);
    assert.equal(fresh.locked, false);
  } finally {
    await pool.query(`DELETE FROM auth_attempt_failures WHERE scope = $1`, [scope]);
  }
});

dbTest("S4: REAUTH_LOCKED persiste entre instancias; éxito no resetea y ventana libera", async () => {
  const pool = await testPool();
  resetRateLimit();
  const password = "right-password";
  const { userId, sessionId } = await seedAdmin(pool, password);
  const keyHash = hashAttemptKey("reauth", reauthAttemptKey(userId, sessionId));
  const clock = clockAt("2026-12-14T12:00:00.000Z");
  const events: SecurityEvent[] = [];
  const storeA = createPostgresReauthAttemptStore(pool);
  const storeB = createPostgresReauthAttemptStore(pool);
  const baseDeps = {
    getSessionContext: async () => ({
      session: { userId, role: "admin" as const },
      sessionId,
    }),
    getIp: async () => "203.0.113.20",
    pool,
    clock,
    securitySink: (event: SecurityEvent) => events.push(event),
  };

  try {
    for (let i = 0; i < 4; i += 1) {
      const res = await requestPaymentConfigReauth(
        { password: "wrong", scope: "payment_credential:write" },
        { ...baseDeps, attemptStore: storeA },
      );
      assert.equal(res.ok, false);
      if (!res.ok) assert.equal(res.error.code, REAUTH_FAILED);
    }

    const success = await requestPaymentConfigReauth(
      { password, scope: "payment_credential:write" },
      { ...baseDeps, attemptStore: storeB },
    );
    assert.equal(success.ok, true);

    const fifth = await requestPaymentConfigReauth(
      { password: "wrong", scope: "payment_credential:write" },
      { ...baseDeps, attemptStore: storeB },
    );
    assert.equal(fifth.ok, false);
    if (!fifth.ok) {
      assert.equal(fifth.error.code, REAUTH_LOCKED);
      assert.equal(fifth.error.retryAfterSec, 900);
    }

    const proofsBefore = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM admin_reauth_proofs WHERE user_id = $1`,
      [userId],
    );
    const sixth = await requestPaymentConfigReauth(
      { password, scope: "payment_credential:write" },
      { ...baseDeps, attemptStore: storeA },
    );
    assert.equal(sixth.ok, false);
    if (!sixth.ok) assert.equal(sixth.error.code, REAUTH_LOCKED);
    const proofsAfter = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM admin_reauth_proofs WHERE user_id = $1`,
      [userId],
    );
    assert.equal(proofsAfter.rows[0]!.n, proofsBefore.rows[0]!.n);
    assert.equal(
      events.filter((event) => event.event === "admin.reauth_granted").length,
      1,
    );

    clock.advance(REAUTH_WINDOW_MS + 1);
    const unlocked = await requestPaymentConfigReauth(
      { password, scope: "payment_credential:write" },
      { ...baseDeps, attemptStore: storeB },
    );
    assert.equal(unlocked.ok, true);
  } finally {
    await cleanupAdmin(pool, userId, keyHash);
  }
});

dbTest("S4: el store por defecto usa Postgres; tabla y eventos sin PII ni secretos", async () => {
  const pool = await testPool();
  resetRateLimit();
  const password = "PII-Secret-123";
  const rawWrong = "Wrong-Secret-456";
  const { userId, sessionId } = await seedAdmin(pool, password);
  const keyHash = hashAttemptKey("reauth", reauthAttemptKey(userId, sessionId));
  const events: SecurityEvent[] = [];

  try {
    const res = await requestPaymentConfigReauth(
      { password: rawWrong, scope: "payment_credential:write" },
      {
        getSessionContext: async () => ({
          session: { userId, role: "admin" as const },
          sessionId,
        }),
        getIp: async () => "203.0.113.21",
        pool,
        clock: clockAt("2026-12-14T12:00:00.000Z"),
        securitySink: (event: SecurityEvent) => events.push(event),
      },
    );
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.error.code, REAUTH_FAILED);

    const rows = await pool.query<{ scope: string; key_hex: string }>(
      `SELECT scope, encode(key_hash, 'hex') AS key_hex
         FROM auth_attempt_failures
        WHERE key_hash = $1`,
      [keyHash],
    );
    assert.equal(rows.rows.length, 1);
    assert.equal(rows.rows[0]!.scope, "reauth");
    assert.equal(rows.rows[0]!.key_hex, keyHash.toString("hex"));
    const rowSerialized = JSON.stringify(rows.rows);
    assert.ok(!rowSerialized.includes(userId));
    assert.ok(!rowSerialized.includes(sessionId));
    assert.ok(!rowSerialized.includes(rawWrong));
    assert.ok(!rowSerialized.includes("PII-Secret-123"));
    const eventSerialized = JSON.stringify(events);
    assert.ok(!eventSerialized.includes(rawWrong));
    assert.ok(!eventSerialized.includes("PII-Secret-123"));
    assert.ok(!eventSerialized.includes(rows.rows[0]!.key_hex));
    assert.ok(!eventSerialized.includes(reauthAttemptKey(userId, sessionId)));
  } finally {
    await cleanupAdmin(pool, userId, keyHash);
  }
});

dbTest("S4: recordFailure concurrente no pierde filas y respeta el umbral", async () => {
  const pool = await testPool();
  const scope = `s4-conc-${randomUUID()}`;
  const keyHash = randomBytes(32);
  const store = new PostgresAttemptStore(pool);
  const now = new Date("2026-12-14T12:00:00.000Z");
  const N = 8;

  try {
    const results = await Promise.all(
      Array.from({ length: N }, () =>
        store.recordFailure({ scope, keyHash, now, policy: POLICY }),
      ),
    );
    const rows = await pool.query<{ id: string }>(
      `SELECT id FROM auth_attempt_failures WHERE scope = $1 AND key_hash = $2`,
      [scope, keyHash],
    );
    assert.equal(rows.rows.length, N);
    assert.deepEqual(
      results.map((result) => result.attempts).sort((a, b) => a - b),
      [1, 2, 3, 4, 5, 6, 7, 8],
    );
    for (const result of results) {
      assert.equal(result.locked, result.attempts >= POLICY.maxAttempts);
    }
    assert.equal(results.filter((result) => result.locked).length, N - 4);

    const locked = await store.checkLocked({ scope, keyHash, now, policy: POLICY });
    assert.equal(locked.locked, true);
    assert.equal(locked.retryAfterSec, 900);
  } finally {
    await pool.query(`DELETE FROM auth_attempt_failures WHERE scope = $1`, [scope]);
  }
});

test("S4: BD caída en checkLocked ⇒ PAYMENT_CONFIG_UNAVAILABLE sin proof", async () => {
  resetRateLimit();
  const queries: string[] = [];
  const events: SecurityEvent[] = [];
  const result = await requestPaymentConfigReauth(
    { password: "whatever", scope: "payment_credential:write" },
    {
      getSessionContext: async () => ({
        session: {
          userId: "22222222-2222-2222-2222-222222222222",
          role: "admin" as const,
        },
        sessionId: "11111111-1111-1111-1111-111111111111",
      }),
      getIp: async () => "203.0.113.22",
      pool: {
        query: async (text: string) => {
          queries.push(text);
          throw new Error("db down");
        },
      },
      clock: clockAt("2026-12-14T12:00:00.000Z"),
      securitySink: (event: SecurityEvent) => events.push(event),
    },
  );
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, PAYMENT_CONFIG_UNAVAILABLE);
  assert.equal(
    queries.some((sql) => sql.includes("admin_reauth_proofs")),
    false,
  );
  assert.equal(
    events.some((event) => event.event === "admin.reauth_granted"),
    false,
  );
});

dbTest("S4: fallo de BD al registrar fallo ⇒ PAYMENT_CONFIG_UNAVAILABLE sin proof", async () => {
  const pool = await testPool();
  resetRateLimit();
  const { userId, sessionId } = await seedAdmin(pool, "right-password");
  const keyHash = hashAttemptKey("reauth", reauthAttemptKey(userId, sessionId));
  const events: SecurityEvent[] = [];
  const failingStore: ReauthAttemptStore = {
    checkLocked: async () => ({ locked: false, retryAfterSec: 0 }),
    recordFailure: async () => {
      throw new Error("store down");
    },
  };

  try {
    const result = await requestPaymentConfigReauth(
      { password: "wrong", scope: "payment_credential:write" },
      {
        getSessionContext: async () => ({
          session: { userId, role: "admin" as const },
          sessionId,
        }),
        getIp: async () => "203.0.113.23",
        pool,
        clock: clockAt("2026-12-14T12:00:00.000Z"),
        securitySink: (event: SecurityEvent) => events.push(event),
        attemptStore: failingStore,
      },
    );
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error.code, PAYMENT_CONFIG_UNAVAILABLE);
    const proofs = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM admin_reauth_proofs WHERE user_id = $1`,
      [userId],
    );
    assert.equal(proofs.rows[0]!.n, 0);
    assert.equal(
      events.some((event) => event.event === "admin.reauth_granted"),
      false,
    );
  } finally {
    await cleanupAdmin(pool, userId, keyHash);
  }
});
