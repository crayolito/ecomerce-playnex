/**
 * Recuperación según método (AC-REC-1..6, AC-SES-3): la cuenta solo-Google
 * recibe `cuenta.google_only` con enlace de un solo uso de 30 min, la cuenta
 * con contraseña recibe el template de siempre, la respuesta no espera al SMTP
 * y `changePassword` sin hash devuelve `PASSWORD_NOT_SET`.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool } from "pg";
import {
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { bootstrapGoogleTestDb, dropGoogleTestDbs } from "../support/google-test-db.ts";
import {
  completePasswordReset,
  requestPasswordReset,
} from "../../src/features/cuenta/application/password-reset.ts";
import { changePassword } from "../../src/features/cuenta/application/change-password.ts";
import { issueUserToken } from "../../src/lib/account/tokens/issue-user-token.ts";
import { loadAccountSettings } from "../../src/lib/account/queries/account-summary.ts";
import { PASSWORD_NOT_SET } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";

const CLOCK = { now: () => new Date("2026-12-12T10:00:00.000Z") };
const captcha = { verify: async () => {} };
const RECOVERY_DB = "playnex_google_recovery_test";
let sharedPool: Pool | null = null;

async function testPool(): Promise<Pool> {
  if (!sharedPool) {
    assert.ok(resolveTestDatabaseUrl());
    const url = await bootstrapGoogleTestDb(RECOVERY_DB);
    sharedPool = await openHarnessPool(url);
  }
  return sharedPool;
}

after(async () => {
  if (sharedPool) await sharedPool.end();
  await dropGoogleTestDbs();
});

function skipIfGated(t: { skip: (reason: string) => void }): boolean {
  if (!isHappyPathAvailable()) {
    console.log("GOOGLE_RECOVERY_GATED: sin playnex_test — P3.");
    t.skip("playnex_test no disponible");
    return true;
  }
  return false;
}

let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  return `198.19.${Math.floor(ipCounter / 254) % 254}.${(ipCounter % 254) + 1}`;
}

async function insertUser(
  pool: Pool,
  opts: { email?: string; passwordHash?: string | null; google?: boolean } = {},
): Promise<{ id: string; email: string }> {
  const email = opts.email ?? `recovery-${randomUUID()}@test.local`;
  const res = await pool.query<{ id: string; email: string }>(
    `INSERT INTO users (email, password_hash, full_name, email_verified_at)
     VALUES ($1, $2, 'Fixture Recovery', now())
     RETURNING id, email::text AS email`,
    [email, opts.passwordHash === undefined ? "fixture-hash" : opts.passwordHash],
  );
  const user = res.rows[0];
  if (opts.google) {
    await pool.query(
      `INSERT INTO user_identities (user_id, provider, provider_subject, email_at_provider, email_verified)
       VALUES ($1, 'google', $2, $3, true)`,
      [user.id, `sub-${randomUUID()}`, email],
    );
  }
  return user;
}

async function cleanup(pool: Pool, userId: string): Promise<void> {
  await pool.query(`DELETE FROM user_identities WHERE user_id = $1`, [userId]);
  await pool.query(`DELETE FROM sessions WHERE user_id = $1`, [userId]);
  await pool.query(`DELETE FROM user_tokens WHERE user_id = $1`, [userId]);
}

type SentEmail = {
  template: string;
  to: string;
  variables: Record<string, unknown>;
};

type SendOk = { ok: true; providerMessageId: string | null };

function emailPort(sent: SentEmail[], send?: () => Promise<SendOk>) {
  return {
    send: async (message: SentEmail): Promise<SendOk> => {
      sent.push(message);
      return send ? send() : { ok: true as const, providerMessageId: null };
    },
  };
}

test("AC-REC-2: cuenta solo-Google recibe cuenta.google_only con enlace de 30 min", async (t) => {
  if (skipIfGated(t)) return;
  const pool = await testPool();
  const user = await insertUser(pool, { passwordHash: null, google: true });
  const sent: SentEmail[] = [];
  try {
    await requestPasswordReset(
      { email: user.email.toUpperCase(), turnstileToken: "ok", ip: nextIp() },
      { pool, clock: CLOCK, captcha, emailPort: emailPort(sent) },
    );
    assert.equal(sent.length, 1);
    assert.equal(sent[0].template, "cuenta.google_only");
    assert.equal(sent[0].to, user.email);
    assert.equal(sent[0].variables.expiresInMinutes, 30);
    const createUrl = String(sent[0].variables.createPasswordUrl);
    assert.match(createUrl, /\/recuperar-contrasena\?token=/);
    assert.match(String(sent[0].variables.loginUrl), /\/login$/);
    const tokens = await pool.query<{ expires_at: Date }>(
      `SELECT expires_at FROM user_tokens WHERE user_id = $1 AND purpose = 'password_reset'`,
      [user.id],
    );
    assert.equal(tokens.rowCount, 1);
    const ttlMinutes = (tokens.rows[0].expires_at.getTime() - CLOCK.now().getTime()) / 60_000;
    assert.equal(ttlMinutes, 30, "el token de reset vive 30 min");
  } finally {
    await cleanup(pool, user.id);
  }
});

test("AC-REC-2: cuenta con contraseña mantiene cuenta.password_reset", async (t) => {
  if (skipIfGated(t)) return;
  const pool = await testPool();
  const user = await insertUser(pool, { passwordHash: "fixture-hash" });
  const sent: SentEmail[] = [];
  try {
    await requestPasswordReset(
      { email: user.email, turnstileToken: "ok", ip: nextIp() },
      { pool, clock: CLOCK, captcha, emailPort: emailPort(sent) },
    );
    assert.equal(sent.length, 1);
    assert.equal(sent[0].template, "cuenta.password_reset");
    assert.match(String(sent[0].variables.resetUrl), /\/recuperar-contrasena\?token=/);
  } finally {
    await cleanup(pool, user.id);
  }
});

test("AC-REC-1: correo inexistente responde igual y no envía nada", async (t) => {
  if (skipIfGated(t)) return;
  const pool = await testPool();
  const sent: SentEmail[] = [];
  await requestPasswordReset(
    { email: `nadie-${randomUUID()}@test.local`, turnstileToken: "ok", ip: nextIp() },
    { pool, clock: CLOCK, captcha, emailPort: emailPort(sent) },
  );
  assert.equal(sent.length, 0);
});

test("AC-REC-5: la respuesta no espera al SMTP", async (t) => {
  if (skipIfGated(t)) return;
  const pool = await testPool();
  const user = await insertUser(pool, { passwordHash: null, google: true });
  const sent: SentEmail[] = [];
  try {
    const started = Date.now();
    const port = emailPort(
      sent,
      () => new Promise<SendOk>(() => {
        /* SMTP colgado: la request no debe esperarlo */
      }),
    );
    await requestPasswordReset(
      { email: user.email, turnstileToken: "ok", ip: nextIp() },
      { pool, clock: CLOCK, captcha, emailPort: port },
    );
    const elapsed = Date.now() - started;
    assert.ok(elapsed < 1_000, `respondió en ${elapsed}ms pese al SMTP colgado`);
    assert.equal(sent.length, 1);
  } finally {
    await cleanup(pool, user.id);
  }
});

test("AC-REC-3: completePasswordReset fija contraseña a una cuenta solo-Google", async (t) => {
  if (skipIfGated(t)) return;
  const pool = await testPool();
  const user = await insertUser(pool, { passwordHash: null, google: true });
  const client = await pool.connect();
  let plaintext = "";
  try {
    const issued = await issueUserToken({
      userId: user.id,
      purpose: "password_reset",
      client,
      clock: CLOCK,
    });
    assert.equal(issued.ok, true);
    if (!issued.ok) return;
    plaintext = issued.plaintext;
  } finally {
    client.release();
  }
  try {
    const result = await completePasswordReset(
      {
        token: plaintext,
        newPassword: "NuevaClave123",
        ip: nextIp(),
        fingerprintHeader: null,
      },
      { pool, clock: CLOCK, hashPasswordFn: async () => "hash-nuevo" },
    );
    assert.equal(result.session.userId, user.id);
    const row = await pool.query<{ password_hash: string | null }>(
      `SELECT password_hash FROM users WHERE id = $1`,
      [user.id],
    );
    assert.equal(row.rows[0].password_hash, "hash-nuevo");
    const identity = await pool.query(`SELECT 1 FROM user_identities WHERE user_id = $1`, [user.id]);
    assert.equal(identity.rowCount, 1, "crear contraseña no desvincula Google");
    const token = await pool.query<{ consumed_at: Date | null }>(
      `SELECT consumed_at FROM user_tokens WHERE user_id = $1`,
      [user.id],
    );
    assert.ok(token.rows[0].consumed_at, "el token es de un solo uso");

    await assert.rejects(
      completePasswordReset(
        { token: plaintext, newPassword: "OtraClave123", ip: nextIp(), fingerprintHeader: null },
        { pool, clock: CLOCK, hashPasswordFn: async () => "hash-otro" },
      ),
      (error: unknown) => error instanceof BusinessError,
      "replay del token rechazado",
    );
  } finally {
    await cleanup(pool, user.id);
  }
});

test("AC-REC-4: changePassword sin contraseña previa ⇒ PASSWORD_NOT_SET", async (t) => {
  if (skipIfGated(t)) return;
  const pool = await testPool();
  const user = await insertUser(pool, { passwordHash: null, google: true });
  try {
    await assert.rejects(
      changePassword(
        {
          userId: user.id,
          currentPassword: "x",
          newPassword: "NuevaClave123",
          keepTokenHash: Buffer.alloc(32),
          ip: nextIp(),
        },
        { pool, clock: CLOCK, hashPasswordFn: async () => "hash-nuevo", verifyPasswordFn: async () => true },
      ),
      (error: unknown) => error instanceof BusinessError && error.code === PASSWORD_NOT_SET,
    );
  } finally {
    await cleanup(pool, user.id);
  }
});

test("AC-SES-3/AC-ID-5: el DTO solo expone hasPassword/googleLinked", async (t) => {
  if (skipIfGated(t)) return;
  const pool = await testPool();
  const user = await insertUser(pool, { passwordHash: null, google: true });
  try {
    const dto = await loadAccountSettings(pool, user.id);
    assert.ok(dto);
    assert.equal(dto.hasPassword, false);
    assert.equal(dto.googleLinked, true);
    for (const leaked of ["provider_subject", "providerSubject", "email_at_provider", "token"]) {
      assert.equal(leaked in dto, false, leaked);
    }
    assert.deepEqual(Object.keys(dto).sort(), [
      "email",
      "emailVerified",
      "fullName",
      "googleLinked",
      "hasPassword",
      "phone",
    ]);
  } finally {
    await cleanup(pool, user.id);
  }
});
