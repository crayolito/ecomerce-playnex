/**
 * U8 — pagos-tick: 401 unificado y sweep intacto (AC-OPS8, 10, 11, 13, 14, S1, S3).
 * El orden `sweepExpireJobs` → `pollPendingBinancePayments` es contrato: moverlo
 * haría que el poll vea órdenes vencidas (memoria #326).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { POST } from "../../src/app/api/cron/pagos-tick/route.ts";
import { __endPoolForTests } from "../../src/lib/db/pool.ts";

process.env.PLAYNEX_DB_HARNESS = "1";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const hasDb = isHappyPathAvailable();

before(() => {
  if (!hasDb) return;
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  process.env.DATABASE_URL = url;
  process.env.CRON_SECRET = "super-secret";
  delete process.env.CRON_SECRET_PREVIOUS;
});

after(async () => {
  delete process.env.DATABASE_URL;
  delete process.env.CRON_SECRET;
  delete process.env.CRON_SECRET_PREVIOUS;
  delete process.env.PLAYNEX_DB_HARNESS;
  await __endPoolForTests();
});

function request(authorization?: string): Request {
  return new Request("http://localhost/api/cron/pagos-tick", {
    method: "POST",
    headers: authorization ? { authorization } : {},
  });
}

test("AC-OPS13: el sweep de expiración corre ANTES del poll (orden congelado)", () => {
  const source = readFileSync(join(root, "src/app/api/cron/pagos-tick/route.ts"), "utf8");
  const sweep = source.indexOf("await sweepExpireJobs(");
  const poll = source.indexOf("await pollPendingBinancePayments(");
  assert.ok(sweep > 0 && poll > 0);
  assert.ok(sweep < poll, "sweepExpireJobs debe ejecutarse antes del poll");
});

test("AC-OPS8/S1: sin Bearer ⇒ 401 INTERNAL_TICK_UNAUTHORIZED (no UNAUTHENTICATED)", async () => {
  process.env.CRON_SECRET = "super-secret";
  const res = await POST(request());
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.equal(body.code, "INTERNAL_TICK_UNAUTHORIZED");
  assert.equal(body.instance, "/api/cron/pagos-tick");
});

test("AC-OPS15e: sin CRON_SECRET ⇒ 503 INTERNAL_TICK_NOT_CONFIGURED", async () => {
  delete process.env.CRON_SECRET;
  const res = await POST(request("Bearer super-secret"));
  assert.equal(res.status, 503);
  assert.equal((await res.json()).code, "INTERNAL_TICK_NOT_CONFIGURED");
  process.env.CRON_SECRET = "super-secret";
});

test("AC-OPS8: 200 { data: { expire, poll } } con sus llaves", { skip: !hasDb }, async () => {
  const res = await POST(request("Bearer super-secret"));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(Object.keys(body), ["data"]);
  assert.deepEqual(Object.keys(body.data).sort(), ["expire", "poll"]);
  assert.deepEqual(Object.keys(body.data.expire).sort(), ["claimed", "expired", "skipped"]);
  assert.deepEqual(Object.keys(body.data.poll).sort(), ["confirmed", "scanned", "skipped"]);
  for (const n of [
    body.data.expire.claimed,
    body.data.expire.expired,
    body.data.expire.skipped,
    body.data.poll.scanned,
    body.data.poll.confirmed,
    body.data.poll.skipped,
  ]) {
    assert.equal(typeof n, "number");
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
