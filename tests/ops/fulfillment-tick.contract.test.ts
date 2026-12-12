/**
 * U7 — fulfillment-tick: contrato congelado (AC-OPS8, 10, 11, 14, S1, S3).
 * La auth ya estaba migrada: acá se fija el set de llaves de `{ data }`
 * (incluido `providerKicks`) y `{ skipped: "locked" }`. No toca `entrega/**`.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { POST } from "../../src/app/api/internal/jobs/fulfillment-tick/route.ts";
import { FULFILLMENT_TICK_LOCK_KEY } from "../../src/features/entrega/infra/advisory-lock.ts";
import { __endPoolForTests } from "../../src/lib/db/pool.ts";

process.env.PLAYNEX_DB_HARNESS = "1";

const hasDb = isHappyPathAvailable();
const DATA_KEYS = [
  "alerts",
  "awaitingManual",
  "claimed",
  "correlationId",
  "dead",
  "delivered",
  "failed",
  "locked",
  "noop",
  "processed",
  "providerIntents",
  "providerKicks",
  "providersWithNewIntents",
  "recovered",
  "retried",
  "timedOut",
];

let pool: Pool | null = null;

before(async () => {
  if (!hasDb) return;
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  process.env.DATABASE_URL = url;
  process.env.CRON_SECRET = "super-secret";
  pool = await openHarnessPool(url);
});

after(async () => {
  if (pool) await pool.end();
  delete process.env.DATABASE_URL;
  delete process.env.CRON_SECRET;
  delete process.env.CRON_SECRET_PREVIOUS;
  delete process.env.PLAYNEX_DB_HARNESS;
  await __endPoolForTests();
});

function request(authorization?: string): Request {
  return new Request("http://localhost/api/internal/jobs/fulfillment-tick", {
    method: "POST",
    headers: authorization ? { authorization } : {},
  });
}

test("AC-OPS8/S1: sin Bearer ⇒ 401 INTERNAL_TICK_UNAUTHORIZED", async () => {
  process.env.CRON_SECRET = "super-secret";
  const res = await POST(request());
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.equal(body.code, "INTERNAL_TICK_UNAUTHORIZED");
  assert.equal(body.instance, "/api/internal/jobs/fulfillment-tick");
});

test("AC-OPS15e: sin CRON_SECRET ⇒ 503 INTERNAL_TICK_NOT_CONFIGURED", async () => {
  delete process.env.CRON_SECRET;
  const res = await POST(request("Bearer super-secret"));
  assert.equal(res.status, 503);
  assert.equal((await res.json()).code, "INTERNAL_TICK_NOT_CONFIGURED");
  process.env.CRON_SECRET = "super-secret";
});

test("AC-OPS8: { data } con las 16 llaves congeladas", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const res = await POST(request("Bearer super-secret"));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(Object.keys(body), ["data"]);
  assert.deepEqual(Object.keys(body.data).sort(), DATA_KEYS);
  assert.equal(body.data.locked, true);
  assert.equal(typeof body.data.correlationId, "string");
  assert.ok(Array.isArray(body.data.providersWithNewIntents));
  assert.equal(typeof body.data.providerKicks, "object");
});

test("AC-OPS9: con el lock tomado ⇒ 200 { skipped: \"locked\" } sin efectos", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const holder = await pool.connect();
  try {
    await holder.query("SELECT pg_advisory_lock($1)", [FULFILLMENT_TICK_LOCK_KEY]);
    const res = await POST(request("Bearer super-secret"));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { skipped: "locked" });
  } finally {
    await holder.query("SELECT pg_advisory_unlock($1)", [FULFILLMENT_TICK_LOCK_KEY]);
    holder.release();
  }
});

test("AC-OPS11: excepción desconocida ⇒ 500 INTERNAL_ERROR con correlationId", { skip: !hasDb }, async () => {
  process.env.DATABASE_URL = "postgres://playnex_test@127.0.0.1:5999/playnex_ops_test";
  await __endPoolForTests();
  const res = await POST(request("Bearer super-secret"));
  assert.equal(res.status, 500);
  const body = await res.json();
  assert.equal(body.code, "INTERNAL_ERROR");
  assert.equal(typeof body.correlationId, "string");
});
