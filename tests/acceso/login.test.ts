import assert from "node:assert/strict";
import { test } from "node:test";
import { login } from "../../src/lib/auth/login.ts";
import { parseLoginBody } from "../../src/lib/auth/login-schema.ts";
import { hashPassword, verifyPassword } from "../../src/lib/auth/password.ts";
import { INVALID_CREDENTIALS, RATE_LIMITED } from "../../src/lib/errors/codes.ts";
import { LOGIN_ACCOUNT_LIMIT, resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";

test("AC-S5.5 Zod", () => {
  assert.equal(parseLoginBody({ email: "a@b.co", password: "x" }).ok, true);
  assert.equal(parseLoginBody({ email: "bad", password: "x" }).ok, false);
  assert.equal(parseLoginBody({ email: "a@b.co", password: "" }).ok, false);
});

test("AC-S5.4 Argon2", async () => {
  const h = await hashPassword("correct-horse");
  assert.equal(await verifyPassword("correct-horse", h), true);
  assert.equal(await verifyPassword("wrong", h), false);
});

function mockPool(user: Record<string, unknown> | null) {
  const client = {
    query: async (sql: string) => {
      if (/INSERT INTO sessions/i.test(sql)) return { rows: [{ id: "sess-1" }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    release: () => {},
  };
  return {
    pool: {
      connect: async () => client,
      query: async (sql: string) => {
        if (/FROM users/i.test(sql)) return { rows: user ? [user] : [], rowCount: user ? 1 : 0 };
        return { rows: [], rowCount: 0 };
      },
    },
  };
}

test("AC-S5.7 happy", async () => {
  resetRateLimit();
  const password_hash = await hashPassword("secret");
  const { pool } = mockPool({ id: "u1", email: "a@b.co", password_hash, role: "customer", status: "active", deleted_at: null });
  const result = await login({ email: "a@b.co", password: "secret", ip: "1.1.1.1" }, { pool: pool as never });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.data.session.role, "customer");
    assert.equal(result.data.setCookie.httpOnly, true);
  }
});

test("AC-S5.7 anti-enum", async () => {
  resetRateLimit();
  const password_hash = await hashPassword("secret");
  const bad = await login({ email: "a@b.co", password: "nope", ip: "2.2.2.2" }, {
    pool: mockPool({ id: "u1", email: "a@b.co", password_hash, role: "customer", status: "active", deleted_at: null }).pool as never,
  });
  const missing = await login({ email: "nobody@b.co", password: "secret", ip: "2.2.2.3" }, { pool: mockPool(null).pool as never });
  assert.equal(bad.ok, false);
  assert.equal(missing.ok, false);
  if (!bad.ok && !missing.ok) {
    assert.equal(bad.error.code, INVALID_CREDENTIALS);
    assert.equal(missing.error.code, INVALID_CREDENTIALS);
  }
});

test("AC-S5.7 suspended/deleted", async () => {
  resetRateLimit();
  const password_hash = await hashPassword("secret");
  for (const user of [
    { id: "u1", email: "a@b.co", password_hash, role: "customer", status: "suspended", deleted_at: null },
    { id: "u2", email: "a@b.co", password_hash, role: "customer", status: "active", deleted_at: "2026-01-01T00:00:00.000Z" },
  ]) {
    const r = await login({ email: "a@b.co", password: "secret", ip: "3.3.3.3" }, { pool: mockPool(user).pool as never });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error.code, INVALID_CREDENTIALS);
  }
});

test("AC-ACC-01: suspendido/eliminado/password mala/email inexistente ⇒ misma respuesta pública", async () => {
  resetRateLimit();
  const password_hash = await hashPassword("secret");
  const cases = [
    {
      email: "susp@b.co",
      ip: "4.4.4.1",
      user: { id: "u-susp", email: "susp@b.co", password_hash, role: "customer", status: "suspended", deleted_at: null },
      password: "secret",
    },
    {
      email: "del@b.co",
      ip: "4.4.4.2",
      user: { id: "u-del", email: "del@b.co", password_hash, role: "customer", status: "active", deleted_at: "2026-01-01T00:00:00.000Z" },
      password: "secret",
    },
    {
      email: "bad@b.co",
      ip: "4.4.4.3",
      user: { id: "u-bad", email: "bad@b.co", password_hash, role: "customer", status: "active", deleted_at: null },
      password: "incorrecta",
    },
    {
      email: "nadie@b.co",
      ip: "4.4.4.4",
      user: null,
      password: "secret",
    },
  ];
  const responses = [];
  for (const item of cases) {
    const result = await login(
      { email: item.email, password: item.password, ip: item.ip },
      { pool: mockPool(item.user).pool as never },
    );
    assert.equal(result.ok, false);
    if (!result.ok) {
      const { correlationId: _cid, ...shape } = result.error;
      responses.push(shape);
    }
  }
  assert.deepEqual(responses[0], responses[1]);
  assert.deepEqual(responses[0], responses[2]);
  assert.deepEqual(responses[0], responses[3]);
  assert.equal(responses[0].code, INVALID_CREDENTIALS);
});

test("AC-ACC-02: el camino suspendido/eliminado invoca verifyPassword (sin atajo temporal)", async () => {
  resetRateLimit();
  const password_hash = "$argon2id$v=19$m=19456,t=2,p=1$FNcguTbU6kqcvQmN776Yxw$yMwoGNfnQQoPvQaGdYSnfWibOk42PRPtehcYihOTtZc";
  for (const user of [
    { id: "u-susp-2", email: "a@b.co", password_hash, role: "customer", status: "suspended", deleted_at: null },
    { id: "u-del-2", email: "a@b.co", password_hash, role: "customer", status: "active", deleted_at: "2026-01-01T00:00:00.000Z" },
  ]) {
    resetRateLimit();
    const calls: Array<{ plain: string; hash: string }> = [];
    const result = await login(
      { email: "a@b.co", password: "intento", ip: "5.5.5.5" },
      {
        pool: mockPool(user).pool as never,
        verifyPasswordFn: async (plain, stored) => {
          calls.push({ plain, hash: stored });
          return false;
        },
        auditLoginBlockedFn: async () => {},
      },
    );
    assert.equal(result.ok, false);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].plain, "intento");
    assert.equal(calls[0].hash, password_hash);
  }
});

test("AC-ACC-03: audit una vez sin PII; rate limit antes; fallo de audit no cambia respuesta", async () => {
  resetRateLimit();
  const password_hash = "$argon2id$v=19$m=19456,t=2,p=1$FNcguTbU6kqcvQmN776Yxw$yMwoGNfnQQoPvQaGdYSnfWibOk42PRPtehcYihOTtZc";
  const suspended = { id: "u-audit", email: "audit@b.co", password_hash, role: "customer", status: "suspended", deleted_at: null };
  const audits: unknown[] = [];
  const result = await login(
    { email: "audit@b.co", password: "x", ip: "6.6.6.6" },
    {
      pool: mockPool(suspended).pool as never,
      verifyPasswordFn: async () => false,
      auditLoginBlockedFn: async (_db, input) => {
        audits.push(input);
      },
    },
  );
  assert.equal(result.ok, false);
  assert.equal(audits.length, 1);
  const audit = audits[0] as Record<string, unknown>;
  assert.equal(audit.action, "auth.login_blocked");
  assert.equal(audit.actorType, "user");
  assert.equal(audit.actorUserId, "u-audit");
  assert.equal(audit.entityType, "user");
  assert.equal(audit.entityId, "u-audit");
  assert.equal(audit.ip, "6.6.6.6");
  const serialized = JSON.stringify(audit);
  for (const forbidden of ["audit@b.co", password_hash, "password", "token", "secret"]) {
    assert.equal(serialized.includes(forbidden), false, forbidden);
  }

  // Fallo de audit: misma respuesta uniforme y el error va al sink.
  resetRateLimit();
  const sinkEvents: unknown[] = [];
  const failed = await login(
    { email: "audit@b.co", password: "x", ip: "6.6.6.7" },
    {
      pool: mockPool(suspended).pool as never,
      verifyPasswordFn: async () => false,
      auditLoginBlockedFn: async () => {
        throw new Error("audit_down");
      },
      auditFailureSink: (event) => sinkEvents.push(event),
    },
  );
  assert.equal(failed.ok, false);
  if (!failed.ok) {
    assert.equal(failed.error.code, INVALID_CREDENTIALS);
    assert.equal(failed.error.detail, "Credenciales inválidas");
  }
  assert.equal(sinkEvents.length, 1);
  assert.equal((sinkEvents[0] as { type: string }).type, "auth_login_blocked_audit_failed");

  // Rate limit corre antes de auditar: al agotar intentos no se audita.
  resetRateLimit();
  const auditCalls: unknown[] = [];
  for (let i = 0; i < LOGIN_ACCOUNT_LIMIT; i++) {
    await login(
      { email: "audit@b.co", password: "x", ip: "6.6.6.8" },
      {
        pool: mockPool(suspended).pool as never,
        verifyPasswordFn: async () => false,
        auditLoginBlockedFn: async () => {},
      },
    );
  }
  const limited = await login(
    { email: "audit@b.co", password: "x", ip: "6.6.6.8" },
    {
      pool: mockPool(suspended).pool as never,
      verifyPasswordFn: async () => false,
      auditLoginBlockedFn: async (_db, input) => {
        auditCalls.push(input);
      },
    },
  );
  assert.equal(limited.ok, false);
  if (!limited.ok) assert.equal(limited.error.code, RATE_LIMITED);
  assert.equal(auditCalls.length, 0);
});

test("AC-S5.7 rate-limited", async () => {
  resetRateLimit();
  const { pool } = mockPool(null);
  let last = await login({ email: "rate@b.co", password: "x", ip: "9.9.9.9" }, { pool: pool as never });
  for (let i = 0; i < LOGIN_ACCOUNT_LIMIT + 2; i++) {
    last = await login({ email: "rate@b.co", password: "x", ip: "9.9.9.9" }, { pool: pool as never });
  }
  assert.equal(last.ok, false);
  if (!last.ok) assert.equal(last.error.code, RATE_LIMITED);
});
