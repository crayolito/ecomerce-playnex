/**
 * Alta, vinculación por sesión, concurrencia y borde antifraude del login
 * Google (AC-LINK-5/6/7, AC-OAUTH-6) contra una base dedicada.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { completeGoogleAuth } from "../../src/features/cuenta/application/google-auth.ts";
import {
  ACCESS_NOT_ALLOWED,
  GOOGLE_EMAIL_MISMATCH,
  GOOGLE_EMAIL_NOT_VERIFIED,
  OAUTH_FAILED,
  UNAUTHENTICATED,
} from "../../src/lib/errors/codes.ts";
import {
  CLOCK,
  auditActions,
  claims,
  cleanup,
  expectBusinessCode,
  googlePoolFactory,
  insertIdentity,
  insertUser,
  nextIp,
  skipIfGated,
} from "../support/google-auth-fixtures.ts";
import { dropGoogleTestDbs } from "../support/google-test-db.ts";

const IP_BASE = 19;
const getPool = googlePoolFactory("playnex_google_registration_test");
let sharedPool: Awaited<ReturnType<typeof getPool>> | null = null;

after(async () => {
  if (sharedPool) await sharedPool.end();
  await dropGoogleTestDbs();
});

async function testPool() {
  sharedPool = await getPool();
  return sharedPool;
}

test("AC-LINK-5: sin usuario ⇒ alta customer activa verificada y auditada", async (t) => {
  if (skipIfGated(t)) return;
  const pool = await testPool();
  const c = claims();
  const result = await completeGoogleAuth(
    {
      claims: c,
      intent: "login",
      sessionUserId: null,
      existingToken: null,
      ip: nextIp(IP_BASE),
      returnTo: "https://evil.example/robo",
    },
    { pool, clock: CLOCK },
  );
  try {
    const user = await pool.query<{
      role: string;
      status: string;
      password_hash: string | null;
      email_verified_at: Date | null;
      email: string;
    }>(
      `SELECT role, status, password_hash, email_verified_at, email::text AS email FROM users WHERE id = $1`,
      [result.userId],
    );
    assert.equal(user.rows[0].role, "customer");
    assert.equal(user.rows[0].status, "active");
    assert.equal(user.rows[0].password_hash, null);
    assert.ok(user.rows[0].email_verified_at);
    assert.equal(user.rows[0].email, c.email.toLowerCase());
    assert.equal(result.redirectTo, "/cuenta", "open redirect descartado");
    assert.ok((await auditActions(pool, result.userId)).includes("auth.google.registered"));
  } finally {
    await cleanup(pool, [result.userId]);
  }
});

test("AC-LINK-5: deny antifraude por IP bloqueada ⇒ no crea cuenta ni identidad", async (t) => {
  if (skipIfGated(t)) return;
  const pool = await testPool();
  const blockedIp = nextIp(IP_BASE);
  const email = `bloqueado-${randomUUID()}@test.local`;
  await pool.query(`INSERT INTO antifraud_blocked_ips (ip, reason) VALUES ($1, 'test')`, [blockedIp]);
  await pool.query(`UPDATE fraud_settings SET block_ip_enabled = true`);
  try {
    await assert.rejects(
      completeGoogleAuth(
        {
          claims: claims({ email }),
          intent: "login",
          sessionUserId: null,
          existingToken: null,
          ip: blockedIp,
          returnTo: null,
        },
        { pool, clock: CLOCK },
      ),
      expectBusinessCode(ACCESS_NOT_ALLOWED),
    );
    const user = await pool.query(`SELECT 1 FROM users WHERE lower(email::text) = lower($1)`, [email]);
    assert.equal(user.rowCount, 0);
  } finally {
    await pool.query(`UPDATE fraud_settings SET block_ip_enabled = false`);
    await pool.query(`DELETE FROM antifraud_blocked_ips WHERE ip = $1`, [blockedIp]);
  }
});

test("AC-LINK-6: intent=link exige sesión, correo coincidente y verificado", async (t) => {
  if (skipIfGated(t)) return;
  const pool = await testPool();
  const user = await insertUser(pool);
  const other = await insertUser(pool);
  const unverified = await insertUser(pool, { verified: false });
  try {
    await assert.rejects(
      completeGoogleAuth(
        {
          claims: claims({ email: user.email }),
          intent: "link",
          sessionUserId: null,
          existingToken: null,
          ip: nextIp(IP_BASE),
          returnTo: null,
        },
        { pool, clock: CLOCK },
      ),
      expectBusinessCode(UNAUTHENTICATED),
    );

    await assert.rejects(
      completeGoogleAuth(
        {
          claims: claims({ email: other.email }),
          intent: "link",
          sessionUserId: user.id,
          existingToken: null,
          ip: nextIp(IP_BASE),
          returnTo: null,
        },
        { pool, clock: CLOCK },
      ),
      expectBusinessCode(GOOGLE_EMAIL_MISMATCH),
    );

    await assert.rejects(
      completeGoogleAuth(
        {
          claims: claims({ email: unverified.email }),
          intent: "link",
          sessionUserId: unverified.id,
          existingToken: null,
          ip: nextIp(IP_BASE),
          returnTo: null,
        },
        { pool, clock: CLOCK },
      ),
      expectBusinessCode(GOOGLE_EMAIL_MISMATCH),
    );

    const linked = await completeGoogleAuth(
      {
        claims: claims({ email: user.email }),
        intent: "link",
        sessionUserId: user.id,
        existingToken: null,
        ip: nextIp(IP_BASE),
        returnTo: "/cuenta/ajustes",
      },
      { pool, clock: CLOCK },
    );
    assert.equal(linked.userId, user.id);
    assert.equal(linked.setCookie, null, "link no rota la sesión actual");
    assert.equal(linked.redirectTo, "/cuenta/ajustes");

    const identity = await pool.query(
      `SELECT 1 FROM user_identities WHERE user_id = $1 AND provider = 'google'`,
      [user.id],
    );
    assert.equal(identity.rowCount, 1);
    assert.ok((await auditActions(pool, user.id)).includes("auth.google.linked"));
  } finally {
    await cleanup(pool, [user.id, other.id, unverified.id]);
  }
});

test("AC-LINK-6: identity de otro usuario + sesión ajena ⇒ OAUTH_FAILED", async (t) => {
  if (skipIfGated(t)) return;
  const pool = await testPool();
  const owner = await insertUser(pool);
  const attacker = await insertUser(pool);
  const sub = `sub-${randomUUID()}`;
  await insertIdentity(pool, owner.id, sub, owner.email);
  try {
    await assert.rejects(
      completeGoogleAuth(
        {
          claims: claims({ sub, email: owner.email }),
          intent: "link",
          sessionUserId: attacker.id,
          existingToken: null,
          ip: nextIp(IP_BASE),
          returnTo: null,
        },
        { pool, clock: CLOCK },
      ),
      expectBusinessCode(OAUTH_FAILED),
    );
  } finally {
    await cleanup(pool, [owner.id, attacker.id]);
  }
});

test("AC-LINK-7: 5 callbacks simultáneos del mismo sub ⇒ 1 cuenta y 1 identidad", async (t) => {
  if (skipIfGated(t)) return;
  const pool = await testPool();
  const c = claims();
  const results = await Promise.all(
    Array.from({ length: 5 }, () =>
      completeGoogleAuth(
        {
          claims: c,
          intent: "login",
          sessionUserId: null,
          existingToken: null,
          ip: nextIp(IP_BASE),
          returnTo: null,
        },
        { pool, clock: CLOCK },
      ),
    ),
  );
  const userId = results[0].userId;
  try {
    assert.equal(new Set(results.map((r) => r.userId)).size, 1);
    const users = await pool.query(`SELECT 1 FROM users WHERE id = $1`, [userId]);
    assert.equal(users.rowCount, 1);
    const identities = await pool.query(
      `SELECT 1 FROM user_identities WHERE provider = 'google' AND provider_subject = $1`,
      [c.sub],
    );
    assert.equal(identities.rowCount, 1);
    const duplicateEmails = await pool.query(
      `SELECT count(*)::int AS n FROM users WHERE lower(email::text) = lower($1)`,
      [c.email],
    );
    assert.equal(duplicateEmails.rows[0].n, 1);
  } finally {
    await cleanup(pool, [userId]);
  }
});

test("AC-OAUTH-6: email_verified=false se rechaza antes de tocar la BD", async (t) => {
  if (skipIfGated(t)) return;
  const pool = await testPool();
  const c = claims({ emailVerified: false });
  try {
    await assert.rejects(
      completeGoogleAuth(
        {
          claims: c,
          intent: "login",
          sessionUserId: null,
          existingToken: null,
          ip: nextIp(IP_BASE),
          returnTo: null,
        },
        { pool, clock: CLOCK },
      ),
      expectBusinessCode(GOOGLE_EMAIL_NOT_VERIFIED),
    );
    const user = await pool.query(`SELECT 1 FROM users WHERE lower(email::text) = lower($1)`, [c.email]);
    assert.equal(user.rowCount, 0);
    const identity = await pool.query(
      `SELECT 1 FROM user_identities WHERE provider_subject = $1`,
      [c.sub],
    );
    assert.equal(identity.rowCount, 0);
  } finally {
    await cleanup(pool, []);
  }
});
