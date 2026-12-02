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
