import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { INTERNAL_ERROR, RATE_LIMITED } from "../../src/lib/errors/codes.ts";
import {
  hashAttemptKey,
  PostgresAttemptStore,
  type AttemptFailureResult,
  type AttemptKeyInput,
  type AttemptLockState,
  type AttemptStore,
} from "../../src/lib/auth/attempt-store.ts";
import { login } from "../../src/lib/auth/login.ts";
import {
  consumePersistentLoginLimits,
  LOGIN_ACCOUNT_SCOPE,
  LOGIN_IP_SCOPE,
} from "../../src/lib/auth/login-rate-limit.ts";
import {
  LOGIN_ACCOUNT_LIMIT,
  LOGIN_IP_LIMIT,
  LOGIN_IP_WINDOW_MS,
} from "../../src/lib/rate-limit/memory-rate-limit.ts";
import { isHappyPathAvailable, openHarnessPool, resolveTestDatabaseUrl } from "../../scripts/pg-test-harness.mjs";

const NOW = new Date("2026-12-16T12:00:00.000Z");
const CLOCK = { now: () => NOW };

class SerialAttemptStore implements AttemptStore {
  private chain: Promise<void> = Promise.resolve();
  private rows: AttemptKeyInput[] = [];

  checkLocked(): Promise<AttemptLockState> {
    return Promise.resolve({ locked: false, retryAfterSec: 0 });
  }

  recordFailure(input: AttemptKeyInput): Promise<AttemptFailureResult> {
    const run = this.chain.then(() => {
      this.rows.push(input);
      const attempts = this.rows.filter(
        (row) => row.scope === input.scope && row.keyHash.equals(input.keyHash),
      ).length;
      const locked = attempts >= input.policy.maxAttempts;
      return {
        locked,
        retryAfterSec: locked ? 60 : 0,
        attempts,
      };
    });
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}

test("límite persistente: 10 por IP y 5 por cuenta, sin el correo en la clave", async () => {
  const store = new SerialAttemptStore();
  const email = "persona@example.com";
  let allowed = 0;
  for (let i = 0; i < LOGIN_IP_LIMIT + 1; i += 1) {
    const result = await consumePersistentLoginLimits(store, {
      ip: "203.0.113.8",
      emailNormalized: `user-${i}@example.com`,
      clock: CLOCK,
    });
    if (result.allowed) allowed += 1;
    else assert.equal(result.retryAfterSec > 0, true);
  }
  assert.equal(allowed, LOGIN_IP_LIMIT);

  const accounts = new SerialAttemptStore();
  let accountAllowed = 0;
  for (let i = 0; i < LOGIN_ACCOUNT_LIMIT + 1; i += 1) {
    const result = await consumePersistentLoginLimits(accounts, {
      ip: `203.0.113.${i + 1}`,
      emailNormalized: email,
      clock: CLOCK,
    });
    if (result.allowed) accountAllowed += 1;
  }
  assert.equal(accountAllowed, LOGIN_ACCOUNT_LIMIT);

  const seen = accounts as unknown as { rows: AttemptKeyInput[] };
  const accountRows = seen.rows.filter((row) => row.scope === LOGIN_ACCOUNT_SCOPE);
  assert.equal(accountRows.length, LOGIN_ACCOUNT_LIMIT + 1);
  for (const row of accountRows) {
    assert.equal(row.scope, LOGIN_ACCOUNT_SCOPE);
    assert.equal(row.scope.includes(email), false);
    assert.equal(row.keyHash.equals(hashAttemptKey(LOGIN_ACCOUNT_SCOPE, email)), true);
  }
});

test("ventana de 15 min: el intento siguiente vuelve a permitirse y el bloqueo informa retryAfterSec", async () => {
  let now = NOW;
  const rows: Array<{ scope: string; keyHash: Buffer; at: Date }> = [];
  const store: AttemptStore = {
    async checkLocked() {
      return { locked: false, retryAfterSec: 0 };
    },
    async recordFailure(input) {
      assert.equal(input.policy.windowMs, LOGIN_IP_WINDOW_MS);
      rows.push({ scope: input.scope, keyHash: input.keyHash, at: input.now });
      const inWindow = rows.filter(
        (row) =>
          row.scope === input.scope &&
          row.keyHash.equals(input.keyHash) &&
          input.now.getTime() - row.at.getTime() < input.policy.windowMs,
      );
      const attempts = inWindow.length;
      const locked = attempts >= input.policy.maxAttempts;
      const oldest = Math.min(...inWindow.map((row) => row.at.getTime()));
      const retryAfterSec = locked
        ? Math.max(1, Math.ceil((input.policy.windowMs - (input.now.getTime() - oldest)) / 1000))
        : 0;
      return { locked, retryAfterSec, attempts };
    },
  };
  for (let i = 0; i < LOGIN_IP_LIMIT; i += 1) {
    const result = await consumePersistentLoginLimits(store, {
      ip: "203.0.113.20",
      emailNormalized: `win-${i}@example.com`,
      clock: { now: () => now },
    });
    assert.equal(result.allowed, true);
  }
  const blocked = await consumePersistentLoginLimits(store, {
    ip: "203.0.113.20",
    emailNormalized: "win-block@example.com",
    clock: { now: () => now },
  });
  assert.equal(blocked.allowed, false);
  if (!blocked.allowed) assert.equal(blocked.retryAfterSec, LOGIN_IP_WINDOW_MS / 1000);
  now = new Date(NOW.getTime() + LOGIN_IP_WINDOW_MS);
  const again = await consumePersistentLoginLimits(store, {
    ip: "203.0.113.20",
    emailNormalized: "win-again@example.com",
    clock: { now: () => now },
  });
  assert.equal(again.allowed, true);
});

test("concurrencia: un almacén atómico no deja pasar más de 10 por IP", async () => {
  const store = new SerialAttemptStore();
  const results = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      consumePersistentLoginLimits(store, {
        ip: "198.51.100.10",
        emailNormalized: `race-${i}@example.com`,
        clock: CLOCK,
      }),
    ),
  );
  assert.equal(results.filter((result) => result.allowed).length, LOGIN_IP_LIMIT);
});

test("si el almacén falla, el login no abre sesión ni busca al usuario", async () => {
  let lookups = 0;
  const lines: string[] = [];
  const original = console.info;
  console.info = (line?: unknown) => {
    lines.push(String(line));
  };
  try {
    const result = await login(
      { email: "persona@example.com", password: "secreta123", ip: "203.0.113.9" },
      {
        attemptStore: {
          async checkLocked() {
            return { locked: false, retryAfterSec: 0 };
          },
          async recordFailure() {
            throw new Error("db down");
          },
        },
        findUserByEmail: async () => {
          lookups += 1;
          return null;
        },
      },
    );
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error.code, INTERNAL_ERROR);
    assert.equal(lookups, 0);
    assert.match(lines.join("\n"), /login_rate_limit_unavailable/);
    assert.equal(lines.join("\n").includes("persona@example.com"), false);
    assert.equal(lines.join("\n").includes("secreta123"), false);
  } finally {
    console.info = original;
  }
});

test("un almacén que ya bloquea responde RATE_LIMITED antes de la contraseña", async () => {
  let lookups = 0;
  const result = await login(
    { email: "persona@example.com", password: "secreta123", ip: "203.0.113.10" },
    {
      attemptStore: {
        async checkLocked() {
          return { locked: true, retryAfterSec: 30 };
        },
        async recordFailure() {
          return { locked: true, retryAfterSec: 30, attempts: 11 };
        },
      },
      findUserByEmail: async () => {
        lookups += 1;
        return null;
      },
    },
  );
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, RATE_LIMITED);
    assert.equal(result.error.retryAfterSec, 30);
  }
  assert.equal(lookups, 0);
});

test("producción no usa el Map: el fuente delega en PostgresAttemptStore", () => {
  const source = readFileSync("src/lib/auth/login.ts", "utf8");
  assert.match(source, /process\.env\.NODE_ENV === "production"/);
  assert.match(source, /new PostgresAttemptStore/);
  assert.match(source, /consumePersistentLoginLimits/);
  const persistent = source.indexOf("new PostgresAttemptStore");
  const memory = source.indexOf("return checkLoginRateLimits");
  assert.equal(persistent > 0 && memory > persistent, true);
});

test("PostgresAttemptStore en el slot: 10 intentos y limpieza de esas filas", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  const pool = await openHarnessPool(url);
  const ip = "203.0.113.77";
  const email = "rate-limit-slot@example.com";
  const store = new PostgresAttemptStore(pool);
  try {
    let allowed = 0;
    for (let i = 0; i < LOGIN_IP_LIMIT + 1; i += 1) {
      const result = await consumePersistentLoginLimits(store, {
        ip,
        emailNormalized: `${i}-${email}`,
        clock: CLOCK,
      });
      if (result.allowed) allowed += 1;
    }
    assert.equal(allowed, LOGIN_IP_LIMIT);
  } finally {
    await pool.query(`DELETE FROM auth_attempt_failures WHERE key_hash = $1 OR key_hash = $2`, [
      hashAttemptKey(LOGIN_IP_SCOPE, ip),
      hashAttemptKey(LOGIN_ACCOUNT_SCOPE, `0-${email}`),
    ]);
    await pool.query(
      `DELETE FROM auth_attempt_failures WHERE scope = $1 AND key_hash = $2`,
      [LOGIN_IP_SCOPE, hashAttemptKey(LOGIN_IP_SCOPE, ip)],
    );
    for (let i = 0; i < LOGIN_IP_LIMIT + 1; i += 1) {
      await pool.query(
        `DELETE FROM auth_attempt_failures WHERE scope = $1 AND key_hash = $2`,
        [LOGIN_ACCOUNT_SCOPE, hashAttemptKey(LOGIN_ACCOUNT_SCOPE, `${i}-${email}`)],
      );
    }
    await pool.end();
  }
});
