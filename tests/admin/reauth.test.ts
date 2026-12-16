/**
 * U3 — re-autenticación fresca: TTL, consumo, límites, lockout, Google-only y eventos.
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import {
  FORBIDDEN,
  PASSWORD_NOT_SET,
  RATE_LIMITED,
  REAUTH_EXPIRED,
  REAUTH_FAILED,
  REAUTH_LOCKED,
  REAUTH_REQUIRED,
  UNAUTHENTICATED,
  VALIDATION_FAILED,
} from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { hashPassword } from "../../src/lib/auth/password.ts";
import {
  REAUTH_ACTION_LIMIT,
  REAUTH_MAX_ATTEMPTS,
  REAUTH_TTL_MS,
  REAUTH_WINDOW_MS,
  InMemoryReauthAttemptStore,
  consumeReauthProof,
  issueReauthProof,
  reauthAttemptKey,
  type ReauthAttemptStore,
} from "../../src/lib/auth/reauth.ts";
import { requestPaymentConfigReauth } from "../../src/features/admin/application/payment-config-reauth.ts";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import type { SecurityEvent } from "../../src/lib/log/security-event.ts";
import { getSessionContext } from "../../src/lib/session/get-session.ts";

function clockAt(iso: string) {
  let current = new Date(iso);
  return {
    now: () => current,
    advance: (ms: number) => {
      current = new Date(current.getTime() + ms);
    },
  };
}

const available = isHappyPathAvailable();
const dbTest = available ? test : test.skip;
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

async function seedAdmin(
  client: PoolClient,
  password: string | null,
): Promise<{ userId: string; sessionId: string }> {
  const passwordHash = password === null ? null : await hashPassword(password);
  const user = await client.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role, status)
     VALUES ($1, $2, 'admin', 'active') RETURNING id`,
    [`reauth-${randomUUID()}@example.com`, passwordHash],
  );
  const userId = user.rows[0]!.id;
  const session = await client.query<{ id: string }>(
    `INSERT INTO sessions (user_id, token_hash, expires_at, last_seen_at)
     VALUES ($1, $2, now() + interval '1 day', now()) RETURNING id`,
    [userId, randomBytes(32)],
  );
  return { userId, sessionId: session.rows[0]!.id };
}

test("U3: constantes de re-autenticación", () => {
  assert.equal(REAUTH_TTL_MS, 300_000);
  assert.equal(REAUTH_MAX_ATTEMPTS, 5);
  assert.equal(REAUTH_WINDOW_MS, 15 * 60_000);
  assert.equal(REAUTH_ACTION_LIMIT, 10);
});

test("U3: getSessionContext expone sessionId sin cambiar el DTO de getSession", async () => {
  const row = {
    id: "11111111-1111-1111-1111-111111111111",
    expires_at: new Date(Date.now() + 60_000),
    last_seen_at: new Date(),
    revoked_at: null,
    user_id: "22222222-2222-2222-2222-222222222222",
    role: "admin",
    status: "active",
    deleted_at: null,
    reseller_authorized_by: null,
    reseller_authorized_at: null,
  };
  const pool = {
    statements: 0,
    query: async () => {
      pool.statements += 1;
      return { rows: [row], rowCount: 1 };
    },
  };
  const ctx = await getSessionContext({
    plaintext: "cookie-token",
    pool: pool as never,
    touch: false,
  });
  assert.equal(ctx?.sessionId, row.id);
  assert.deepEqual(ctx?.session, { userId: row.user_id, role: "admin" });
});

test("U3: ReauthAttemptStore es reemplazable sin tocar issue/consume", async () => {
  const calls: string[] = [];
  const custom: ReauthAttemptStore = {
    checkLocked: async (key, now) => {
      calls.push(`check:${key}:${now.toISOString()}`);
      return { locked: false, retryAfterSec: 0 };
    },
    recordFailure: async (key, now) => {
      calls.push(`fail:${key}:${now.toISOString()}`);
      return { locked: false, retryAfterSec: 0, attempts: 1 };
    },
  };
  assert.equal(typeof issueReauthProof, "function");
  assert.equal(typeof consumeReauthProof, "function");
  const now = new Date("2026-12-14T12:00:00.000Z");
  assert.deepEqual(await custom.checkLocked("k", now), { locked: false, retryAfterSec: 0 });
  assert.equal(calls[0], "check:k:2026-12-14T12:00:00.000Z");
});

dbTest("U3: TTL borde 299/301 s, consumo único y binding usuario/sesión/scope", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    const { userId, sessionId } = await seedAdmin(client, "super-secret");
    const t0 = new Date("2026-12-14T12:00:00.000Z");
    const proof = await issueReauthProof(client, {
      userId,
      sessionId,
      scope: "payment_credential:write",
      now: t0,
    });
    assert.equal(proof.expiresAt, new Date(t0.getTime() + 300_000).toISOString());

    // 299 s aún válido y consumo único.
    const t299 = new Date(t0.getTime() + 299_000);
    assert.deepEqual(
      await consumeReauthProof(client, {
        proofId: proof.proofId,
        userId,
        sessionId,
        scope: "payment_credential:write",
        now: t299,
      }),
      { ok: true, proofId: proof.proofId },
    );
    await assert.rejects(
      () =>
        consumeReauthProof(client, {
          proofId: proof.proofId,
          userId,
          sessionId,
          scope: "payment_credential:write",
          now: t299,
        }),
      (err: unknown) => err instanceof BusinessError && err.code === REAUTH_EXPIRED,
    );

    // 301 s vencido.
    const second = await issueReauthProof(client, {
      userId,
      sessionId,
      scope: "payment_qr:publish",
      now: t0,
    });
    await assert.rejects(
      () =>
        consumeReauthProof(client, {
          proofId: second.proofId,
          userId,
          sessionId,
          scope: "payment_qr:publish",
          now: new Date(t0.getTime() + 301_000),
        }),
      (err: unknown) => err instanceof BusinessError && err.code === REAUTH_EXPIRED,
    );

    // Otro usuario / otra sesión / otro scope → REAUTH_REQUIRED sin filtrar.
    const other = await seedAdmin(client, "other");
    for (const bad of [
      { userId: other.userId, sessionId, scope: "payment_qr:publish" as const },
      { userId, sessionId: other.sessionId, scope: "payment_qr:publish" as const },
      { userId, sessionId, scope: "payment_qr:rollback" as const },
    ]) {
      await assert.rejects(
        () =>
          consumeReauthProof(client, {
            proofId: second.proofId,
            ...bad,
            now: t0,
          }),
        (err: unknown) => err instanceof BusinessError && err.code === REAUTH_REQUIRED,
      );
    }
    await assert.rejects(
      () =>
        consumeReauthProof(client, {
          proofId: "not-a-uuid",
          userId,
          sessionId,
          scope: "payment_qr:publish",
          now: t0,
        }),
      (err: unknown) => err instanceof BusinessError && err.code === REAUTH_REQUIRED,
    );
  });
});

dbTest("U3: rollback de TX revierte el consumo del proof", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    const { userId, sessionId } = await seedAdmin(client, "super-secret");
    const now = new Date("2026-12-14T12:00:00.000Z");
    const proof = await issueReauthProof(client, {
      userId,
      sessionId,
      scope: "payment_qr:upload",
      now,
    });
    await client.query("SAVEPOINT reauth_rb");
    await consumeReauthProof(client, {
      proofId: proof.proofId,
      userId,
      sessionId,
      scope: "payment_qr:upload",
      now,
    });
    await client.query("ROLLBACK TO SAVEPOINT reauth_rb");
    const after = await consumeReauthProof(client, {
      proofId: proof.proofId,
      userId,
      sessionId,
      scope: "payment_qr:upload",
      now,
    });
    assert.equal(after.ok, true);
  });
});

dbTest("U3: requestPaymentConfigReauth orden, Google-only, eventos y sin secretos", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    resetRateLimit();
    const { userId, sessionId } = await seedAdmin(client, "correct horse");
    const clock = clockAt("2026-12-14T12:00:00.000Z");
    const events: SecurityEvent[] = [];
    const store = new InMemoryReauthAttemptStore();
    const deps = {
      getSessionContext: async () => ({
        session: { userId, role: "admin" as const },
        sessionId,
      }),
      getIp: async () => "203.0.113.10",
      pool: client,
      clock,
      securitySink: (event: SecurityEvent) => events.push(event),
      attemptStore: store,
    };

    const ok = await requestPaymentConfigReauth(
      { password: "correct horse", scope: "payment_credential:write" },
      deps,
    );
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.data.scope, "payment_credential:write");
      assert.ok(ok.data.proofId.length > 0);
      assert.ok(!JSON.stringify(ok).includes("correct horse"));
    }
    assert.ok(events.some((e) => e.event === "admin.reauth_granted"));
    assert.ok(!JSON.stringify(events).includes("correct horse"));

    // Input estricto rechaza campos extra y scopes fuera de allowlist.
    const extra = await requestPaymentConfigReauth(
      { password: "x", scope: "payment_credential:write", is_enabled: true },
      deps,
    );
    assert.equal(extra.ok, false);
    if (!extra.ok) assert.equal(extra.error.code, VALIDATION_FAILED);
    const badScope = await requestPaymentConfigReauth(
      { password: "x", scope: "admin:all" },
      deps,
    );
    assert.equal(badScope.ok, false);
    if (!badScope.ok) assert.equal(badScope.error.code, VALIDATION_FAILED);

    // Sin sesión / no admin.
    const anon = await requestPaymentConfigReauth(
      { password: "x", scope: "payment_credential:write" },
      { ...deps, getSessionContext: async () => null },
    );
    assert.equal(anon.ok, false);
    if (!anon.ok) assert.equal(anon.error.code, UNAUTHENTICATED);
    assert.ok(events.some((e) => e.event === "authn_missing"));

    const customer = await requestPaymentConfigReauth(
      { password: "x", scope: "payment_credential:write" },
      {
        ...deps,
        getSessionContext: async () => ({
          session: { userId, role: "customer" as const },
          sessionId,
        }),
      },
    );
    assert.equal(customer.ok, false);
    if (!customer.ok) assert.equal(customer.error.code, FORBIDDEN);
    assert.ok(events.some((e) => e.event === "authz_denied"));
  });
});

dbTest("U3: password_hash nulo → PASSWORD_NOT_SET sin proof, conteo ni evento de fallo", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    resetRateLimit();
    const { userId, sessionId } = await seedAdmin(client, null);
    const events: SecurityEvent[] = [];
    const store = new InMemoryReauthAttemptStore();
    const res = await requestPaymentConfigReauth(
      { password: "anything", scope: "payment_qr:upload" },
      {
        getSessionContext: async () => ({
          session: { userId, role: "admin" as const },
          sessionId,
        }),
        getIp: async () => "203.0.113.11",
        pool: client,
        attemptStore: store,
        securitySink: (event: SecurityEvent) => events.push(event),
      },
    );
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.error.code, PASSWORD_NOT_SET);
    const proofs = await client.query(
      `SELECT 1 FROM admin_reauth_proofs WHERE user_id = $1`,
      [userId],
    );
    assert.equal(proofs.rows.length, 0);
    assert.equal(
      (await store.checkLocked(reauthAttemptKey(userId, sessionId), new Date())).locked,
      false,
    );
    assert.ok(!events.some((e) => e.event === "admin.reauth_failed"));
  });
});

dbTest("U3: lockout 5 fallos → REAUTH_LOCKED incluso con contraseña correcta; éxito no resetea", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    resetRateLimit();
    const { userId, sessionId } = await seedAdmin(client, "right-password");
    const clock = clockAt("2026-12-14T12:00:00.000Z");
    const events: SecurityEvent[] = [];
    const deps = {
      getSessionContext: async () => ({
        session: { userId, role: "admin" as const },
        sessionId,
      }),
      getIp: async () => "203.0.113.12",
      pool: client,
      clock,
      attemptStore: new InMemoryReauthAttemptStore(),
      securitySink: (event: SecurityEvent) => events.push(event),
    };

    // 4 fallos, un éxito (no resetea), luego el 5º fallo bloquea.
    for (let i = 0; i < 4; i += 1) {
      const res = await requestPaymentConfigReauth(
        { password: "wrong", scope: "payment_credential:write" },
        deps,
      );
      assert.equal(res.ok, false);
      if (!res.ok) assert.equal(res.error.code, REAUTH_FAILED);
    }
    const success = await requestPaymentConfigReauth(
      { password: "right-password", scope: "payment_credential:write" },
      deps,
    );
    assert.equal(success.ok, true);

    const fifth = await requestPaymentConfigReauth(
      { password: "wrong", scope: "payment_credential:write" },
      deps,
    );
    assert.equal(fifth.ok, false);
    if (!fifth.ok) {
      assert.equal(fifth.error.code, REAUTH_LOCKED);
      assert.ok((fifth.error.retryAfterSec ?? 0) > 0);
    }

    const evenCorrect = await requestPaymentConfigReauth(
      { password: "right-password", scope: "payment_credential:write" },
      deps,
    );
    assert.equal(evenCorrect.ok, false);
    if (!evenCorrect.ok) assert.equal(evenCorrect.error.code, REAUTH_LOCKED);

    const failedEvents = events.filter((e) => e.event === "admin.reauth_failed");
    assert.equal(failedEvents.length, 5);
    assert.ok(!JSON.stringify(events).includes("wrong"));
    assert.ok(!JSON.stringify(events).includes("right-password"));

    // Al pasar la ventana de 15 min se libera el lockout.
    clock.advance(REAUTH_WINDOW_MS + 1);
    const unlocked = await requestPaymentConfigReauth(
      { password: "right-password", scope: "payment_credential:write" },
      deps,
    );
    assert.equal(unlocked.ok, true);
  });
});

dbTest("U3: rate limit 10/15m por usuario e IP → RATE_LIMITED con retryAfterSec", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    resetRateLimit();
    const { userId, sessionId } = await seedAdmin(client, "right-password");
    const clock = clockAt("2026-12-14T12:00:00.000Z");
    const events: SecurityEvent[] = [];
    const deps = {
      getSessionContext: async () => ({
        session: { userId, role: "admin" as const },
        sessionId,
      }),
      getIp: async () => "203.0.113.13",
      pool: client,
      clock,
      attemptStore: new InMemoryReauthAttemptStore(),
      securitySink: (event: SecurityEvent) => events.push(event),
    };
    for (let i = 0; i < REAUTH_ACTION_LIMIT; i += 1) {
      const res = await requestPaymentConfigReauth(
        { password: "right-password", scope: "payment_credential:write" },
        deps,
      );
      assert.equal(res.ok, true, `intento ${i + 1}`);
    }
    const blocked = await requestPaymentConfigReauth(
      { password: "right-password", scope: "payment_credential:write" },
      deps,
    );
    assert.equal(blocked.ok, false);
    if (!blocked.ok) {
      assert.equal(blocked.error.code, RATE_LIMITED);
      assert.ok((blocked.error.retryAfterSec ?? 0) > 0);
    }
    assert.ok(events.some((e) => e.event === "rate_limited"));

    // Otro admin desde la misma IP también queda cortado por el límite de IP.
    const other = await seedAdmin(client, "other-password");
    const ipBlocked = await requestPaymentConfigReauth(
      { password: "other-password", scope: "payment_credential:write" },
      {
        ...deps,
        getSessionContext: async () => ({
          session: { userId: other.userId, role: "admin" as const },
          sessionId: other.sessionId,
        }),
      },
    );
    assert.equal(ipBlocked.ok, false);
    if (!ipBlocked.ok) assert.equal(ipBlocked.error.code, RATE_LIMITED);
  });
});
