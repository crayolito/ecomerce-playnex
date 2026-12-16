/**
 * U20 — `purge-tick`: las 5 funciones SQL de retención con lock, presupuesto y
 * contrato propio (AC-OPS34…39, S4 de hardening-datos). Implementa y testea;
 * **no activa** nada.
 *
 * Presupuesto y fallo aislado se prueban sobre `runRetentionPurge` con un
 * cliente falso (el reloj es dato, no magia); idempotencia, no-destrucción y
 * contrato, sobre BD real. La ventana de `refunds` (30 días, estados
 * terminales) ya está cubierta por `tests/entrega/integration.test.ts`.
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { POST } from "../../src/app/api/internal/jobs/purge-tick/route.ts";
import { __endPoolForTests } from "../../src/lib/db/pool.ts";
import {
  PURGE_FUNCTIONS,
  runRetentionPurge,
  type PurgeQueryable,
} from "../../src/lib/db/purge.ts";

process.env.PLAYNEX_DB_HARNESS = "1";

const hasDb = isHappyPathAvailable();
const LOCK_KEY = 4249001;
const DATA_KEYS = [
  "authAttempts",
  "correlationId",
  "durationMs",
  "guestContact",
  "sessions",
  "skippedFunctions",
  "userTokens",
  "webhookEvents",
];

let pool: Pool | null = null;
let userId: string | null = null;
let oldSession: string | null = null;
let recentSession: string | null = null;
const tokenIds: string[] = [];
let authScope: string | null = null;
let oldAuthAttemptId: number | null = null;
let recentAuthAttemptId: number | null = null;

function tokenHash(): Buffer {
  return randomBytes(16);
}

before(async () => {
  if (!hasDb) return;
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  process.env.DATABASE_URL = url;
  process.env.CRON_SECRET = "super-secret";
  pool = await openHarnessPool(url);

  // Fixture: 1 usuario, sesiones y tokens a un día del borde de cada ventana.
  userId = randomUUID();
  await pool.query(
    `INSERT INTO users (id, email, password_hash) VALUES ($1, $2, 'x')`,
    [userId, `purge-${userId}@test.local`],
  );
  oldSession = randomUUID();
  recentSession = randomUUID();
  await pool.query(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at)
     VALUES ($1, $2, $3, now() - interval '31 days'),
            ($4, $2, $5, now() - interval '29 days')`,
    [oldSession, userId, tokenHash(), recentSession, tokenHash()],
  );
  // Solo puede haber un token pendiente por (user, purpose): los dos pendientes
  // vencidos van con propósitos distintos.
  const tokens: Array<{
    purpose: "email_verify" | "password_reset";
    consumed: number | null;
    invalidated: number | null;
    expiresIn: number;
  }> = [
    { purpose: "email_verify", consumed: 91, invalidated: null, expiresIn: 0 }, // fuera de ventana (90 d) ⇒ se borra
    { purpose: "email_verify", consumed: 89, invalidated: null, expiresIn: 0 }, // a un día del borde ⇒ intacto
    { purpose: "email_verify", consumed: null, invalidated: 31, expiresIn: 1 }, // invalidado fuera de ventana ⇒ se borra
    { purpose: "password_reset", consumed: null, invalidated: 29, expiresIn: 1 }, // a un día del borde ⇒ intacto
    { purpose: "email_verify", consumed: null, invalidated: null, expiresIn: -31 }, // pendiente vencido ⇒ se borra
    { purpose: "password_reset", consumed: null, invalidated: null, expiresIn: -29 }, // a un día del borde ⇒ intacto
  ];
  for (const { purpose, consumed, invalidated, expiresIn } of tokens) {
    const id = randomUUID();
    tokenIds.push(id);
    await pool.query(
      `INSERT INTO user_tokens
         (id, user_id, purpose, token_hash, created_at, expires_at, consumed_at, invalidated_at)
       VALUES ($1, $2, $3, $4, now() - interval '200 days',
               now() + ($5::int * interval '1 day'),
               CASE WHEN $6::int IS NULL THEN NULL ELSE now() - ($6::int * interval '1 day') END,
               CASE WHEN $7::int IS NULL THEN NULL ELSE now() - ($7::int * interval '1 day') END)`,
      [id, userId, purpose, tokenHash(), expiresIn, consumed, invalidated],
    );
  }

  // Fallos de auth: uno fuera de la retención fija de 24 h y uno reciente.
  authScope = `purge-test-${randomUUID()}`;
  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO auth_attempt_failures (scope, key_hash, failed_at)
     VALUES ($1, $2, now() - interval '25 hours'),
            ($1, $3, now() - interval '23 hours')
     RETURNING id`,
    [authScope, randomBytes(32), randomBytes(32)],
  );
  oldAuthAttemptId = Number(inserted.rows[0]!.id);
  recentAuthAttemptId = Number(inserted.rows[1]!.id);
});

after(async () => {
  if (pool) {
    if (userId) {
      await pool.query(`DELETE FROM sessions WHERE user_id = $1`, [userId]);
      await pool.query(`DELETE FROM user_tokens WHERE user_id = $1`, [userId]);
      await pool.query(`DELETE FROM users WHERE id = $1`, [userId]);
    }
    if (authScope) {
      await pool.query(`DELETE FROM auth_attempt_failures WHERE scope = $1`, [authScope]);
    }
    await pool.end();
  }
  delete process.env.DATABASE_URL;
  delete process.env.CRON_SECRET;
  delete process.env.PLAYNEX_DB_HARNESS;
  await __endPoolForTests();
});

function request(authorization?: string): Request {
  return new Request("http://localhost/api/internal/jobs/purge-tick", {
    method: "POST",
    headers: authorization ? { authorization } : {},
  });
}

function fakeClient(options: {
  failOn?: string;
  onCreate?: () => void;
}): PurgeQueryable & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async query(text: string) {
      calls.push(text);
      if (text.includes("purge_expired_sessions()")) options.onCreate?.();
      if (options.failOn && text.includes(options.failOn)) {
        throw new Error("purge boom");
      }
      return { rows: [{ n: 3 }] };
    },
  };
}

test("AC-OPS8/S1: sin Bearer ⇒ 401; sin CRON_SECRET ⇒ 503", async () => {
  process.env.CRON_SECRET = "super-secret";
  const denied = await POST(request());
  assert.equal(denied.status, 401);
  assert.equal((await denied.json()).code, "INTERNAL_TICK_UNAUTHORIZED");

  delete process.env.CRON_SECRET;
  const missing = await POST(request("Bearer super-secret"));
  assert.equal(missing.status, 503);
  assert.equal((await missing.json()).code, "INTERNAL_TICK_NOT_CONFIGURED");
  process.env.CRON_SECRET = "super-secret";
});

test("AC-OPS34: invoca exactamente las 5 funciones SQL, una vez cada una", () => {
  // El contrato pasó de 4 a 5 funciones por spec (`hardening-datos`, S4):
  // `auth_attempt_failures` suma su purga de 24 h. No es un assert relajado:
  // es el contrato nuevo declarado en `odd/tasks/hardening-datos.md`.
  assert.deepEqual(
    PURGE_FUNCTIONS.map((entry) => entry.fn),
    [
      "purge_expired_sessions",
      "purge_expired_user_tokens",
      "purge_refund_guest_contact",
      "purge_webhook_events",
      "purge_expired_auth_attempts",
    ],
  );
  const client = fakeClient({});
  return runRetentionPurge({ client, correlationId: "c-1" }).then((run) => {
    const selects = client.calls.filter((sql) => sql.startsWith("SELECT purge_"));
    assert.equal(selects.length, 5);
    assert.equal(run.data.sessions, 3);
    assert.equal(run.data.userTokens, 3);
    assert.equal(run.data.guestContact, 3);
    assert.equal(run.data.webhookEvents, 3);
    assert.equal(run.data.authAttempts, 3);
    assert.deepEqual(run.data.skippedFunctions, []);
    assert.equal(run.error, null);
  });
});

test("AC-OPS36: presupuesto agotado ⇒ las restantes no se ejecutan y quedan null", async () => {
  let now = 0;
  const client = fakeClient({
    // la primera función consume todo el presupuesto
    onCreate: () => {
      now = 31_000;
    },
  });
  const run = await runRetentionPurge({
    client,
    correlationId: "c-2",
    budgetMs: 30_000,
    clock: () => now,
  });
  assert.deepEqual(run.data.skippedFunctions, [
    "purge_expired_user_tokens",
    "purge_refund_guest_contact",
    "purge_webhook_events",
    "purge_expired_auth_attempts",
  ]);
  assert.equal(run.data.sessions, 3);
  assert.equal(run.data.userTokens, null);
  assert.equal(run.data.guestContact, null);
  assert.equal(run.data.webhookEvents, null);
  assert.equal(run.data.authAttempts, null);
  assert.equal(
    client.calls.some((sql) => sql.includes("purge_expired_user_tokens()")),
    false,
  );
});

test("AC-OPS36: statement_timeout acotado al remanente y al techo de 25 s", async () => {
  const client = fakeClient({});
  await runRetentionPurge({ client, correlationId: "c-3", budgetMs: 60_000 });
  const timeouts = client.calls.filter((sql) => sql.startsWith("SET LOCAL statement_timeout"));
  assert.equal(timeouts.length, 5);
  for (const sql of timeouts) {
    const ms = Number(/= (\d+)$/.exec(sql)?.[1]);
    assert.ok(ms > 0 && ms <= 25_000, sql);
  }
});

test("AC-OPS37: fallo de la segunda ⇒ la tercera corre y el error se reporta", async () => {
  const client = fakeClient({ failOn: "purge_expired_user_tokens()" });
  const run = await runRetentionPurge({ client, correlationId: "c-4" });
  assert.notEqual(run.error, null);
  assert.equal(run.data.userTokens, null);
  assert.equal(run.data.guestContact, 3);
  assert.equal(run.data.webhookEvents, 3);
  assert.equal(run.data.authAttempts, 3);
  assert.equal(
    client.calls.some((sql) => sql.includes("purge_refund_guest_contact()")),
    true,
  );
  assert.equal(client.calls.includes("ROLLBACK"), true);
});

test("AC-OPS35: lock tomado ⇒ 200 { skipped: \"locked\" } sin correr purgas", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const holder = await pool.connect();
  try {
    await holder.query("SELECT pg_advisory_lock($1)", [LOCK_KEY]);
    const res = await POST(request("Bearer super-secret"));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { skipped: "locked" });
  } finally {
    await holder.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]);
    holder.release();
  }
});

test("AC-OPS35/38: contrato exacto, ventana de 30/90 días e idempotencia", { skip: !hasDb }, async () => {
  assert.ok(pool && userId);
  const first = await POST(request("Bearer super-secret"));
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  assert.deepEqual(Object.keys(firstBody), ["data"]);
  assert.deepEqual(Object.keys(firstBody.data).sort(), DATA_KEYS);
  assert.equal(typeof firstBody.data.sessions, "number");
  assert.equal(typeof firstBody.data.userTokens, "number");
  assert.equal(typeof firstBody.data.guestContact, "number");
  assert.equal(typeof firstBody.data.webhookEvents, "number");
  assert.equal(typeof firstBody.data.authAttempts, "number");
  assert.deepEqual(firstBody.data.skippedFunctions, []);
  assert.equal(typeof firstBody.data.correlationId, "string");
  assert.ok(firstBody.data.sessions >= 1);
  assert.ok(firstBody.data.userTokens >= 3);

  // Fuera de ventana borrado; a un día del borde intacto.
  const sessions = await pool.query<{ id: string }>(
    `SELECT id FROM sessions WHERE user_id = $1`,
    [userId],
  );
  assert.deepEqual(
    sessions.rows.map((row) => row.id),
    [recentSession],
  );
  const tokens = await pool.query<{ id: string }>(
    `SELECT id FROM user_tokens WHERE user_id = $1`,
    [userId],
  );
  const survivors = new Set(tokens.rows.map((row) => row.id));
  assert.equal(survivors.size, 3);
  assert.equal(survivors.has(tokenIds[1]), true);
  assert.equal(survivors.has(tokenIds[3]), true);
  assert.equal(survivors.has(tokenIds[5]), true);

  // auth_attempt_failures: fuera de 24 h borrado; el reciente intacto.
  const attempts = await pool.query<{ id: string }>(
    `SELECT id FROM auth_attempt_failures WHERE scope = $1`,
    [authScope],
  );
  assert.deepEqual(
    attempts.rows.map((row) => Number(row.id)),
    [recentAuthAttemptId],
  );
  assert.equal(firstBody.data.authAttempts >= 1, true);
  assert.ok(oldAuthAttemptId !== null && recentAuthAttemptId !== null);

  // Segunda corrida sobre el mismo fixture: ya no hay nada que borrar.
  const second = await POST(request("Bearer super-secret"));
  assert.equal(second.status, 200);
  const secondBody = await second.json();
  assert.equal(secondBody.data.sessions, 0);
  assert.equal(secondBody.data.userTokens, 0);
  assert.equal(secondBody.data.webhookEvents, 0);
  assert.equal(secondBody.data.authAttempts, 0);
});
