/**
 * U5 — contrato congelado de `email-tick` (AC-OPS8, 11, 14, S1, S3).
 * La unidad NO migra auth: ya usa `requireCronBearer` e `internalFailure`.
 * Acá se congela el set exacto de llaves de `{ data }` y el 500 tipado.
 */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { POST } from "../../src/app/api/internal/jobs/email-tick/route.ts";
import { __endPoolForTests } from "../../src/lib/db/pool.ts";

// El handler usa el pool de app: para apuntarlo a la base del worktree se declara
// contexto de harness (el guard de DSN lo exige, no se relaja).
process.env.PLAYNEX_DB_HARNESS = "1";

const hasDb = isHappyPathAvailable();
const DATA_KEYS = [
  "claimed",
  "correlationId",
  "dead",
  "duplicated",
  "recovered",
  "retried",
  "sent",
];

function request(authorization?: string): Request {
  return new Request("http://localhost/api/internal/jobs/email-tick", {
    method: "POST",
    headers: authorization ? { authorization } : {},
  });
}

async function restoreEnv(): Promise<void> {
  delete process.env.DATABASE_URL;
  delete process.env.CRON_SECRET;
  delete process.env.CRON_SECRET_PREVIOUS;
  delete process.env.PLAYNEX_DB_HARNESS;
  await __endPoolForTests();
}

after(restoreEnv);

test("AC-OPS8/S1: sin Bearer ⇒ 401 INTERNAL_TICK_UNAUTHORIZED y no toca el worker", async () => {
  process.env.CRON_SECRET = "super-secret";
  const res = await POST(request());
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.equal(body.code, "INTERNAL_TICK_UNAUTHORIZED");
  assert.equal(body.instance, "/api/internal/jobs/email-tick");
  assert.equal(body.status, 401);
  assert.equal(typeof body.correlationId, "string");
  assert.equal(JSON.stringify(body).includes("super-secret"), false);
});

test("AC-OPS15e: sin CRON_SECRET ⇒ 503 INTERNAL_TICK_NOT_CONFIGURED", async () => {
  delete process.env.CRON_SECRET;
  const res = await POST(request("Bearer super-secret"));
  assert.equal(res.status, 503);
  assert.equal((await res.json()).code, "INTERNAL_TICK_NOT_CONFIGURED");
});

test("AC-OPS8: 200 { data } con las 7 llaves congeladas", { skip: !hasDb }, async () => {
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  process.env.DATABASE_URL = url;
  process.env.CRON_SECRET = "super-secret";
  delete process.env.CRON_SECRET_PREVIOUS;
  await __endPoolForTests();

  const res = await POST(request("Bearer super-secret"));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(Object.keys(body), ["data"]);
  assert.deepEqual(Object.keys(body.data).sort(), DATA_KEYS);
  for (const key of ["claimed", "sent", "duplicated", "retried", "dead", "recovered"]) {
    assert.equal(typeof body.data[key], "number", key);
  }
  assert.equal(typeof body.data.correlationId, "string");
});

test("AC-OPS11: excepción desconocida ⇒ 500 INTERNAL_ERROR con correlationId", { skip: !hasDb }, async () => {
  process.env.CRON_SECRET = "super-secret";
  delete process.env.CRON_SECRET_PREVIOUS;
  // DSN local válido como forma pero sin servidor: el pool falla al conectar.
  process.env.DATABASE_URL = "postgres://playnex_test@127.0.0.1:5999/playnex_ops_test";
  await __endPoolForTests();

  const res = await POST(request("Bearer super-secret"));
  assert.equal(res.status, 500);
  const body = await res.json();
  assert.equal(body.code, "INTERNAL_ERROR");
  assert.equal(body.instance, "/api/internal/jobs/email-tick");
  assert.equal(typeof body.correlationId, "string");
  assert.equal(/5999|playnex_test|ECONNREFUSED/.test(JSON.stringify(body)), false);
});
