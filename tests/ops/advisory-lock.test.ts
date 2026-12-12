/**
 * U10 — helper de advisory lock compartido (AC-OPS12).
 * try/release sobre BD real con dos conexiones distintas: el lock es de sesión,
 * no de transacción. La clave de Entrega queda intacta (4245001).
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { releaseAdvisoryLock, tryAcquireAdvisoryLock } from "../../src/lib/db/advisory-lock.ts";
import {
  FULFILLMENT_TICK_LOCK_KEY,
  releaseFulfillmentTickLock,
  tryAcquireFulfillmentTickLock,
} from "../../src/features/entrega/infra/advisory-lock.ts";

const hasDb = isHappyPathAvailable();
const KEY = 424_599_001;

let pool: Pool | null = null;
let a: PoolClient | null = null;
let b: PoolClient | null = null;

before(async () => {
  if (!hasDb) return;
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  pool = await openHarnessPool(url);
  a = await pool.connect();
  b = await pool.connect();
});

after(async () => {
  if (a) a.release();
  if (b) b.release();
  if (pool) await pool.end();
});

test("AC-OPS12: una conexión toma el lock, la otra no; al liberar, la otra entra", { skip: !hasDb }, async () => {
  assert.ok(a && b);
  assert.equal(await tryAcquireAdvisoryLock(a, KEY), true);
  assert.equal(await tryAcquireAdvisoryLock(b, KEY), false);
  assert.equal(await releaseAdvisoryLock(a, KEY), true);
  assert.equal(await tryAcquireAdvisoryLock(b, KEY), true);
  assert.equal(await releaseAdvisoryLock(b, KEY), true);
});

test("AC-OPS12: liberar sin tener el lock no lanza (false)", { skip: !hasDb }, async () => {
  assert.ok(a);
  assert.equal(await releaseAdvisoryLock(a, KEY), false);
});

test("AC-OPS12: el wrapper de entrega conserva la clave y delega", { skip: !hasDb }, async () => {
  assert.ok(a && b);
  assert.equal(FULFILLMENT_TICK_LOCK_KEY, 4_245_001);
  assert.equal(await tryAcquireFulfillmentTickLock(a), true);
  assert.equal(await tryAcquireFulfillmentTickLock(b), false);
  await releaseFulfillmentTickLock(a);
  // el lock quedó libre para la otra sesión
  assert.equal(await tryAcquireAdvisoryLock(b, FULFILLMENT_TICK_LOCK_KEY), true);
  await releaseAdvisoryLock(b, FULFILLMENT_TICK_LOCK_KEY);
});
