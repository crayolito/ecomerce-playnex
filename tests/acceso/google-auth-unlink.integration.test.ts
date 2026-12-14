/**
 * Desvinculación de Google (AC-SES-2/AC-ID-4): falla cerrado si es el único
 * método, exige la contraseña actual, revoca las demás sesiones y audita.
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { unlinkGoogle } from "../../src/features/cuenta/application/google-auth.ts";
import {
  CURRENT_PASSWORD_INVALID,
  LAST_AUTH_METHOD,
  RATE_LIMITED,
  RESOURCE_NOT_FOUND,
} from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import {
  CLOCK,
  auditActions,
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

const IP_BASE = 20;
const getPool = googlePoolFactory("playnex_google_unlink_test");
let sharedPool: Awaited<ReturnType<typeof getPool>> | null = null;

after(async () => {
  if (sharedPool) await sharedPool.end();
  await dropGoogleTestDbs();
});

async function testPool() {
  sharedPool = await getPool();
  return sharedPool;
}

test("AC-SES-2/AC-ID-4: unlink como único método ⇒ LAST_AUTH_METHOD sin borrar", async (t) => {
  if (skipIfGated(t)) return;
  const pool = await testPool();
  const user = await insertUser(pool, { passwordHash: null });
  await insertIdentity(pool, user.id, `sub-${randomUUID()}`, user.email);
  try {
    await assert.rejects(
      unlinkGoogle(
        {
          userId: user.id,
          currentPassword: "x",
          keepTokenHash: randomBytes(32),
          ip: nextIp(IP_BASE),
        },
        { pool, clock: CLOCK, verifyPasswordFn: async () => true },
      ),
      expectBusinessCode(LAST_AUTH_METHOD),
    );
    const identity = await pool.query(`SELECT 1 FROM user_identities WHERE user_id = $1`, [user.id]);
    assert.equal(identity.rowCount, 1);
  } finally {
    await cleanup(pool, [user.id]);
  }
});

test("AC-SES-2: password incorrecta no desvincula", async (t) => {
  if (skipIfGated(t)) return;
  const pool = await testPool();
  const user = await insertUser(pool);
  await insertIdentity(pool, user.id, `sub-${randomUUID()}`, user.email);
  try {
    await assert.rejects(
      unlinkGoogle(
        {
          userId: user.id,
          currentPassword: "mala",
          keepTokenHash: randomBytes(32),
          ip: nextIp(IP_BASE),
        },
        { pool, clock: CLOCK, verifyPasswordFn: async () => false },
      ),
      expectBusinessCode(CURRENT_PASSWORD_INVALID),
    );
    const identity = await pool.query(`SELECT 1 FROM user_identities WHERE user_id = $1`, [user.id]);
    assert.equal(identity.rowCount, 1);
  } finally {
    await cleanup(pool, [user.id]);
  }
});

test("AC-SES-2: unlink revoca las otras sesiones y audita", async (t) => {
  if (skipIfGated(t)) return;
  const pool = await testPool();
  const user = await insertUser(pool);
  await insertIdentity(pool, user.id, `sub-${randomUUID()}`, user.email);
  const keep = await insertSession(pool, user.id);
  const other = await insertSession(pool, user.id);
  try {
    await unlinkGoogle(
      {
        userId: user.id,
        currentPassword: "correcta",
        keepTokenHash: keep,
        ip: nextIp(IP_BASE),
      },
      { pool, clock: CLOCK, verifyPasswordFn: async (plain, hash) => plain === "correcta" && hash === "fixture-hash" },
    );
    const identity = await pool.query(`SELECT 1 FROM user_identities WHERE user_id = $1`, [user.id]);
    assert.equal(identity.rowCount, 0);
    const sessions = await pool.query<{ hash: Buffer; revoked_at: Date | null }>(
      `SELECT token_hash AS hash, revoked_at FROM sessions WHERE user_id = $1`,
      [user.id],
    );
    const kept = sessions.rows.find((row) => Buffer.compare(row.hash, keep) === 0);
    const revoked = sessions.rows.find((row) => Buffer.compare(row.hash, other) === 0);
    assert.equal(kept?.revoked_at, null);
    assert.ok(revoked?.revoked_at);
    assert.ok((await auditActions(pool, user.id)).includes("auth.google.unlinked"));
  } finally {
    await cleanup(pool, [user.id]);
  }
});

test("AC-SES-2: sin identidad ⇒ RESOURCE_NOT_FOUND; rate limit 5/h", async (t) => {
  if (skipIfGated(t)) return;
  const pool = await testPool();
  const user = await insertUser(pool);
  const deps = { pool, clock: CLOCK, verifyPasswordFn: async () => true };
  try {
    await assert.rejects(
      unlinkGoogle(
        { userId: user.id, currentPassword: "x", keepTokenHash: randomBytes(32), ip: nextIp(IP_BASE) },
        deps,
      ),
      expectBusinessCode(RESOURCE_NOT_FOUND),
    );

    const attempts = Array.from({ length: 6 }, () =>
      unlinkGoogle(
        { userId: user.id, currentPassword: "x", keepTokenHash: randomBytes(32), ip: nextIp(IP_BASE) },
        deps,
      ),
    );
    const settled = await Promise.allSettled(attempts);
    const codes = settled.map((entry) =>
      entry.status === "rejected" && entry.reason instanceof BusinessError
        ? entry.reason.code
        : "OK",
    );
    assert.equal(
      codes.filter((code) => code === RESOURCE_NOT_FOUND).length,
      4,
      codes.join(","),
    );
    assert.equal(codes.filter((code) => code === RATE_LIMITED).length, 2);
  } finally {
    await cleanup(pool, [user.id]);
  }
});
