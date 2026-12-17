/**
 * Flujos de escritura de Cuenta contra `playnex_test` real: registro (con su
 * carrera por correo), cambio de contraseña con revocación selectiva y reenvío
 * de verificación. Los casos de uso abren su propia conexión, así que las
 * fixtures se commitean y se limpian en `finally`.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import type { Queryable } from "../../src/lib/db/queryable.ts";
import { CURRENT_PASSWORD_INVALID } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { registerUser } from "../../src/features/cuenta/application/register-user.ts";
import { changePassword } from "../../src/features/cuenta/application/change-password.ts";
import { resendEmailVerification } from "../../src/features/cuenta/application/email-verification.ts";

let sharedPool: Pool | null = null;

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

let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  // Dos octetos de contador: 250 IPs repetian bucket al pasar de 250 casos.
  return `203.0.${Math.floor(ipCounter / 254) % 254}.${(ipCounter % 254) + 1}`;
}

async function insertUser(
  db: Queryable,
  opts: { verified?: boolean; passwordHash?: string } = {},
): Promise<{ id: string; email: string }> {
  const email = `cuenta-${randomUUID()}@test.local`;
  const res = await db.query<{ id: string; email: string }>(
    `INSERT INTO users (email, password_hash, full_name, email_verified_at)
     VALUES ($1, $2, 'Fixture Cuenta', $3)
     RETURNING id, email::text AS email`,
    [email, opts.passwordHash ?? "fixture-hash", opts.verified ? new Date().toISOString() : null],
  );
  return res.rows[0];
}

async function cleanupUser(pool: Pool, userId: string): Promise<void> {
  await pool.query(`DELETE FROM user_tokens WHERE user_id = $1`, [userId]);
  await pool.query(`DELETE FROM sessions WHERE user_id = $1`, [userId]);
  await pool.query(`DELETE FROM registration_ip_observations WHERE user_id = $1`, [userId]);
  await pool.query(`DELETE FROM user_device_fingerprints WHERE user_id = $1`, [userId]);
  await pool.query(`DELETE FROM users WHERE id = $1`, [userId]);
}

type SentEmail = { template: string; to: string };

function fakeDeps(pool: Pool) {
  const calls = { hash: 0, captcha: 0 };
  const sent: SentEmail[] = [];
  return {
    calls,
    sent,
    deps: {
      pool,
      captcha: {
        verify: async () => {
          calls.captcha += 1;
        },
      },
      emailPort: {
        send: async (message: { template: string; to: string }) => {
          sent.push({ template: message.template, to: message.to });
          return { ok: true, providerMessageId: null } as const;
        },
      },
      hashPasswordFn: async (plain: string) => {
        calls.hash += 1;
        return `hash-${plain}`;
      },
    },
  };
}

test("AC-G1..G8/A11 runtime: registro crea cuenta+sesión y la rama existente hace el mismo trabajo", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  const { calls, sent, deps } = fakeDeps(pool);
  const email = `cuenta-${randomUUID()}@test.local`;
  let userId: string | null = null;
  try {
    const first = await registerUser(
      {
        fullName: "Persona Nueva",
        email,
        phone: "+59170000001",
        password: "clave-larga-1",
        turnstileToken: "fixture",
        ip: nextIp(),
        fingerprintHeader: null,
      },
      deps,
    );
    assert.equal(first.outcome, "new");
    assert.equal(typeof first.sessionPlaintext, "string");
    assert.ok(first.sessionPlaintext && first.sessionPlaintext.length > 0);
    userId = first.userId;
    assert.equal(calls.captcha, 1);
    assert.equal(calls.hash, 1, "Argon2 una vez en la rama nueva");
    assert.deepEqual(sent.map((s) => s.template), [], "alta nueva: sin mail de verificación");

    const created = await pool.query<{
      role: string;
      status: string;
      email_verified_at: Date | null;
      password_hash: string;
      phone: string | null;
    }>(
      `SELECT role, status, email_verified_at, password_hash, phone FROM users WHERE id = $1`,
      [first.userId],
    );
    assert.equal(created.rows[0].role, "customer", "rol del servidor");
    assert.equal(created.rows[0].status, "active");
    assert.equal(created.rows[0].email_verified_at, null, "no nace verificado");
    assert.equal(created.rows[0].password_hash, "hash-clave-larga-1");
    assert.equal(created.rows[0].phone, "+59170000001");

    const tokens = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM user_tokens WHERE user_id = $1 AND purpose = 'email_verify'`,
      [first.userId],
    );
    assert.equal(tokens.rows[0].n, 0, "sin token de verificación en el alta");

    const sessions = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM sessions WHERE user_id = $1 AND revoked_at IS NULL`,
      [first.userId],
    );
    assert.equal(sessions.rows[0].n, 1, "sesión emitida en el alta");

    // Misma email: mismo trabajo observable (Argon2 + captcha) y correo account_exists.
    const second = await registerUser(
      {
        fullName: "Otra Persona",
        email,
        phone: null,
        password: "clave-larga-2",
        turnstileToken: "fixture",
        ip: nextIp(),
        fingerprintHeader: null,
      },
      deps,
    );
    assert.equal(second.outcome, "existing");
    assert.equal(second.userId, first.userId);
    assert.equal(second.sessionPlaintext, undefined);
    assert.equal(calls.captcha, 2, "captcha en ambas ramas");
    assert.equal(calls.hash, 2, "AC-A11: Argon2 también en la rama existente");
    assert.deepEqual(sent.map((s) => s.template), ["cuenta.account_exists"]);
    assert.deepEqual(sent.map((s) => s.to), [email], "correo del registro, nunca del body");

    const users = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM users WHERE lower(email::text) = lower($1) AND deleted_at IS NULL`,
      [email],
    );
    assert.equal(users.rows[0].n, 1, "no se duplica la cuenta");
    const hashAfter = await pool.query<{ password_hash: string }>(
      `SELECT password_hash FROM users WHERE id = $1`,
      [first.userId],
    );
    assert.equal(hashAfter.rows[0].password_hash, "hash-clave-larga-1", "no se pisa el hash");
    const tokensAfter = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM user_tokens WHERE user_id = $1 AND purpose = 'email_verify'`,
      [first.userId],
    );
    assert.equal(tokensAfter.rows[0].n, 0, "la rama existente no emite token");
  } finally {
    if (userId) await cleanupUser(pool, userId);
  }
});

test("AC-G5 runtime: dos registros concurrentes del mismo correo → 1 usuario", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  const email = `cuenta-${randomUUID()}@test.local`;
  const { deps } = fakeDeps(pool);
  const input = (password: string) => ({
    fullName: "Carrera",
    email,
    phone: null,
    password,
    turnstileToken: "fixture",
    ip: nextIp(),
    fingerprintHeader: null,
  });
  let userId: string | null = null;
  try {
    const results = await Promise.all([
      registerUser(input("clave-carrera-1"), deps),
      registerUser(input("clave-carrera-2"), deps),
    ]);
    assert.equal(results.length, 2);
    assert.deepEqual(
      results.map((r) => r.outcome).sort(),
      ["existing", "new"],
      "una gana el alta, la otra cae en la rama genérica",
    );
    assert.equal(results[0].userId, results[1].userId);
    userId = results[0].userId;

    const users = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM users WHERE lower(email::text) = lower($1) AND deleted_at IS NULL`,
      [email],
    );
    assert.equal(users.rows[0].n, 1);
  } finally {
    if (userId) await cleanupUser(pool, userId);
  }
});

test("AC-P9/D6 runtime: cambio de password revoca todas menos la sesión actual", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  const user = await insertUser(pool);
  const keep = Buffer.from(`keep-${randomUUID()}`);
  try {
    const insertSession = (tokenHash: Buffer) =>
      pool.query(
        `INSERT INTO sessions (user_id, token_hash, created_at, expires_at, last_seen_at)
         VALUES ($1, $2, now(), now() + interval '1 day', now())`,
        [user.id, tokenHash],
      );
    await insertSession(keep);
    await insertSession(Buffer.from(`old-a-${randomUUID()}`));
    await insertSession(Buffer.from(`old-b-${randomUUID()}`));

    await changePassword(
      {
        userId: user.id,
        currentPassword: "actual-clave",
        newPassword: "nueva-clave-1",
        keepTokenHash: keep,
        ip: nextIp(),
      },
      {
        pool,
        hashPasswordFn: async () => "hash-renovado",
        verifyPasswordFn: async (plain, stored) => plain === "actual-clave" && stored === "fixture-hash",
      },
    );

    const stored = await pool.query<{ password_hash: string }>(
      `SELECT password_hash FROM users WHERE id = $1`,
      [user.id],
    );
    assert.equal(stored.rows[0].password_hash, "hash-renovado");

    const sessions = await pool.query<{ token_hash: string; revoked_at: Date | null }>(
      `SELECT encode(token_hash, 'hex') AS token_hash, revoked_at FROM sessions WHERE user_id = $1`,
      [user.id],
    );
    const kept = sessions.rows.find((s) => s.token_hash === keep.toString("hex"));
    assert.ok(kept);
    assert.equal(kept.revoked_at, null, "la sesión actual sobrevive");
    assert.equal(sessions.rows.filter((s) => s.revoked_at != null).length, 2, "las otras se revocan");

    // Contraseña actual incorrecta: no cambia hash ni revoca.
    const wrong = await changePassword(
      {
        userId: user.id,
        currentPassword: "mala",
        newPassword: "otra-clave-2",
        keepTokenHash: keep,
        ip: nextIp(),
      },
      {
        pool,
        hashPasswordFn: async () => "hash-nunca",
        verifyPasswordFn: async () => false,
      },
    ).catch((e: unknown) => e);
    assert.equal(wrong instanceof BusinessError && wrong.code === CURRENT_PASSWORD_INVALID, true);
    const after = await pool.query<{ password_hash: string }>(
      `SELECT password_hash FROM users WHERE id = $1`,
      [user.id],
    );
    assert.equal(after.rows[0].password_hash, "hash-renovado", "no se pisa con la actual inválida");

    // Política de la nueva: se valida ANTES de tocar la BD.
    const policy = await changePassword(
      {
        userId: user.id,
        currentPassword: "actual-clave",
        newPassword: "corta",
        keepTokenHash: keep,
        ip: nextIp(),
      },
      { pool, hashPasswordFn: async () => "hash-nunca", verifyPasswordFn: async () => true },
    ).catch((e: unknown) => e);
    assert.equal(policy instanceof BusinessError && policy.code === "PASSWORD_POLICY_VIOLATION", true);
  } finally {
    await cleanupUser(pool, user.id);
  }
});

test("AC-V2/V8 runtime: reenvío usa el correo del usuario y no toca cuentas verificadas", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  const pending = await insertUser(pool);
  const verified = await insertUser(pool, { verified: true });
  const sent: SentEmail[] = [];
  const deps = {
    pool,
    emailPort: {
      send: async (message: { template: string; to: string }) => {
        sent.push({ template: message.template, to: message.to });
        return { ok: true, providerMessageId: null } as const;
      },
    },
  };
  try {
    const first = await resendEmailVerification({ userId: pending.id, ip: nextIp() }, deps);
    assert.deepEqual(first, { alreadyVerified: false });
    assert.deepEqual(sent, [{ template: "cuenta.email_verify", to: pending.email }]);
    const tokens = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM user_tokens WHERE user_id = $1 AND purpose = 'email_verify'`,
      [pending.id],
    );
    assert.equal(tokens.rows[0].n, 1);

    const again = await resendEmailVerification({ userId: pending.id, ip: nextIp() }, deps);
    assert.deepEqual(again, { alreadyVerified: false }, "reenviar invalida el anterior");
    const pendingTokens = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM user_tokens
        WHERE user_id = $1 AND purpose = 'email_verify'
          AND consumed_at IS NULL AND invalidated_at IS NULL`,
      [pending.id],
    );
    assert.equal(pendingTokens.rows[0].n, 1, "un solo pendiente vigente");

    const already = await resendEmailVerification({ userId: verified.id, ip: nextIp() }, deps);
    assert.deepEqual(already, { alreadyVerified: true });
    const ghost = await resendEmailVerification({ userId: randomUUID(), ip: nextIp() }, deps);
    assert.deepEqual(ghost, { alreadyVerified: false }, "no filtra si existe o no");
    assert.equal(sent.length, 2, "solo los dos reenvíos de la cuenta pendiente");
  } finally {
    await cleanupUser(pool, pending.id);
    await cleanupUser(pool, verified.id);
  }
});
