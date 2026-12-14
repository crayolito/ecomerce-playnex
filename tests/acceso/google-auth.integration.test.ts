/**
 * Flujos de identidad Google contra una base dedicada (AC-LINK-1..4,
 * AC-OAUTH-8). Los casos de uso abren su propia conexión: las fixtures se
 * crean con commits y se limpian en `finally` (el audit es append-only).
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import {
  completeGoogleAuth,
} from "../../src/features/cuenta/application/google-auth.ts";
import { login } from "../../src/lib/auth/login.ts";
import {
  INVALID_CREDENTIALS,
  OAUTH_FAILED,
} from "../../src/lib/errors/codes.ts";
import {
  CLOCK,
  auditActions,
  claims,
  cleanup,
  expectBusinessCode,
  googlePoolFactory,
  insertIdentity,
  insertSession,
  insertUser,
  nextIp,
  skipIfGated,
} from "../support/google-auth-fixtures.ts";
import { dropGoogleTestDbs } from "../support/google-test-db.ts";

const IP_BASE = 18;
const getPool = googlePoolFactory("playnex_google_flows_test");
let sharedPool: Awaited<ReturnType<typeof getPool>> | null = null;

after(async () => {
  if (sharedPool) await sharedPool.end();
  await dropGoogleTestDbs();
});

async function testPool() {
  sharedPool = await getPool();
  return sharedPool;
}

test("AC-LINK-1: identidad existente inicia sesión y no re-vincula por correo", async (t) => {
  if (skipIfGated(t)) return;
  const db = await testPool();
  const user = await insertUser(db, { verified: true });
  const sub = `sub-${randomUUID()}`;
  await insertIdentity(db, user.id, sub, user.email);
  try {
    const before = await db.query(`SELECT count(*)::int AS n FROM user_identities WHERE user_id = $1`, [user.id]);
    const result = await completeGoogleAuth(
      {
        claims: claims({ sub, email: user.email }),
        intent: "login",
        sessionUserId: null,
        existingToken: null,
        ip: nextIp(IP_BASE),
        returnTo: "/cuenta?tab=pedidos",
      },
      { pool: db, clock: CLOCK },
    );
    assert.equal(result.userId, user.id);
    assert.equal(result.role, "customer");
    assert.ok(result.setCookie, "login con Google rota sesión");
    assert.equal(result.redirectTo, "/cuenta?tab=pedidos");
    const afterCount = await db.query(`SELECT count(*)::int AS n FROM user_identities WHERE user_id = $1`, [user.id]);
    assert.equal(afterCount.rows[0].n, before.rows[0].n);
    assert.deepEqual(await auditActions(db, user.id), ["oauth_login"]);
    const session = await db.query(
      `SELECT count(*)::int AS n FROM sessions WHERE user_id = $1 AND revoked_at IS NULL`,
      [user.id],
    );
    assert.equal(session.rows[0].n, 1);
    const lastLogin = await db.query<{ last_login_at: Date | null }>(
      `SELECT last_login_at FROM users WHERE id = $1`,
      [user.id],
    );
    assert.ok(lastLogin.rows[0].last_login_at);
  } finally {
    await cleanup(db, [user.id]);
  }
});

test("AC-LINK-1: si el correo del proveedor cambió, solo actualiza la identidad", async (t) => {
  if (skipIfGated(t)) return;
  const db = await testPool();
  const user = await insertUser(db);
  const sub = `sub-${randomUUID()}`;
  const original = `viejo-${randomUUID()}@test.local`;
  await insertIdentity(db, user.id, sub, original);
  try {
    const result = await completeGoogleAuth(
      {
        claims: claims({ sub, email: user.email }),
        intent: "login",
        sessionUserId: null,
        existingToken: null,
        ip: nextIp(IP_BASE),
        returnTo: null,
      },
      { pool: db, clock: CLOCK },
    );
    assert.equal(result.userId, user.id);
    const identity = await db.query<{ email_at_provider: string }>(
      `SELECT email_at_provider::text AS email_at_provider FROM user_identities WHERE user_id = $1`,
      [user.id],
    );
    assert.equal(identity.rows[0].email_at_provider, user.email);
    assert.ok((await auditActions(db, user.id)).includes("auth.google.linked"));
  } finally {
    await cleanup(db, [user.id]);
  }
});

test("AC-LINK-2: usuario verificado por correo ⇒ vincula y crea sesión en una TX", async (t) => {
  if (skipIfGated(t)) return;
  const db = await testPool();
  const user = await insertUser(db, { verified: true });
  try {
    const result = await completeGoogleAuth(
      {
        claims: claims({ email: user.email.toUpperCase() }),
        intent: "login",
        sessionUserId: null,
        existingToken: null,
        ip: nextIp(IP_BASE),
        returnTo: null,
      },
      { pool: db, clock: CLOCK },
    );
    assert.equal(result.userId, user.id);
    assert.ok(result.setCookie);
    const identity = await db.query(`SELECT 1 FROM user_identities WHERE user_id = $1`, [user.id]);
    assert.equal(identity.rowCount, 1);
    assert.ok((await auditActions(db, user.id)).includes("auth.google.linked"));
  } finally {
    await cleanup(db, [user.id]);
  }
});

test("AC-LINK-3: reemplazo de cuenta local sin verificar conserva fila y pedidos", async (t) => {
  if (skipIfGated(t)) return;
  const db = await testPool();
  const user = await insertUser(db, { verified: false, passwordHash: "hash-viejo", fullName: null });
  await insertSession(db, user.id);
  const order = await db.query<{ id: string }>(
    `INSERT INTO orders (user_id, buyer_type, price_audience, subtotal, total, fx_rate_to_bob)
     VALUES ($1, 'customer', 'client', 10, 10, 6.96) RETURNING id`,
    [user.id],
  );
  const orderId = order.rows[0].id;
  const pending = randomBytes(32);
  await db.query(
    `INSERT INTO user_tokens (user_id, purpose, token_hash, expires_at, created_at)
     VALUES ($1, 'password_reset', $2, now() + interval '30 minutes', $3)`,
    [user.id, pending, CLOCK.now().toISOString()],
  );
  try {
    const result = await completeGoogleAuth(
      {
        claims: claims({ email: user.email, name: "Nombre Google" }),
        intent: "login",
        sessionUserId: null,
        existingToken: null,
        ip: nextIp(IP_BASE),
        returnTo: null,
      },
      { pool: db, clock: CLOCK },
    );
    assert.equal(result.userId, user.id);
    const row = await db.query<{
      password_hash: string | null;
      email_verified_at: Date | null;
      full_name: string | null;
    }>(`SELECT password_hash, email_verified_at, full_name FROM users WHERE id = $1`, [user.id]);
    assert.equal(row.rows[0].password_hash, null);
    assert.ok(row.rows[0].email_verified_at);
    assert.equal(row.rows[0].full_name, "Nombre Google");
    const token = await db.query<{ invalidated_at: Date | null }>(
      `SELECT invalidated_at FROM user_tokens WHERE user_id = $1`,
      [user.id],
    );
    assert.ok(token.rows[0].invalidated_at, "los tokens pendientes quedan invalidados");
    const keptOrder = await db.query(`SELECT 1 FROM orders WHERE id = $1 AND user_id = $2`, [
      orderId,
      user.id,
    ]);
    assert.equal(keptOrder.rowCount, 1, "el reemplazo conserva la fila y sus pedidos");
    const sessions = await db.query<{ total: number; live: number }>(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE revoked_at IS NULL)::int AS live
         FROM sessions WHERE user_id = $1`,
      [user.id],
    );
    assert.ok(sessions.rows[0].total >= 2);
    assert.equal(sessions.rows[0].live, 1, "solo la sesión nueva queda viva");
    assert.ok((await auditActions(db, user.id)).includes("auth.google.replaced"));
    const audit = await db.query<{ before: unknown; after: unknown }>(
      `SELECT before, after FROM audit_log WHERE actor_user_id = $1 AND action = 'auth.google.replaced'`,
      [user.id],
    );
    const serialized = JSON.stringify(audit.rows[0]);
    for (const secret of ["hash-viejo", "google-sub-", pending.toString("base64url")]) {
      assert.equal(serialized.includes(secret), false, `audit sin secreto: ${secret}`);
    }

    const localLogin = await login(
      { email: user.email, password: "cualquiera", ip: nextIp(IP_BASE) },
      {
        pool: db,
        clock: CLOCK,
        verifyPasswordFn: async () => {
          assert.fail("no debe verificar contraseña: el hash quedó NULL");
        },
      },
    );
    assert.equal(localLogin.ok, false);
    if (!localLogin.ok) assert.equal(localLogin.error.code, INVALID_CREDENTIALS);
  } finally {
    await db.query(`DELETE FROM orders WHERE user_id = $1`, [user.id]);
    await cleanup(db, [user.id]);
  }
});

test("AC-LINK-4/AC-OAUTH-8: usuario suspendido o identity inactiva ⇒ OAUTH_FAILED genérico", async (t) => {
  if (skipIfGated(t)) return;
  const db = await testPool();
  const suspended = await insertUser(db, { status: "suspended" });
  const inactiveWithIdentity = await insertUser(db, { status: "suspended" });
  const sub = `sub-${randomUUID()}`;
  await insertIdentity(db, inactiveWithIdentity.id, sub, inactiveWithIdentity.email);
  try {
    const byEmail = completeGoogleAuth(
      {
        claims: claims({ email: suspended.email }),
        intent: "login",
        sessionUserId: null,
        existingToken: null,
        ip: nextIp(IP_BASE),
        returnTo: null,
      },
      { pool: db, clock: CLOCK },
    );
    await assert.rejects(byEmail, expectBusinessCode(OAUTH_FAILED));

    const byIdentity = completeGoogleAuth(
      {
        claims: claims({ sub, email: inactiveWithIdentity.email }),
        intent: "login",
        sessionUserId: null,
        existingToken: null,
        ip: nextIp(IP_BASE),
        returnTo: null,
      },
      { pool: db, clock: CLOCK },
    );
    await assert.rejects(byIdentity, expectBusinessCode(OAUTH_FAILED));
    const identities = await db.query(
      `SELECT 1 FROM user_identities WHERE user_id = $1`,
      [suspended.id],
    );
    assert.equal(identities.rowCount, 0, "un rechazo no vincula");
  } finally {
    await cleanup(db, [suspended.id, inactiveWithIdentity.id]);
  }
});
