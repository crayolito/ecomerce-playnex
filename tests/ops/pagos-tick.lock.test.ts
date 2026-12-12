/**
 * U12 — lock de pagos-tick (AC-OPS9, 12, 13, 29): cubre la corrida completa
 * (expire + poll). Segunda corrida ⇒ skipped sin tocar jobs. El sweep sigue
 * invocándose en la corrida que sí entra.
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
import { POST } from "../../src/app/api/cron/pagos-tick/route.ts";
import { __endPoolForTests } from "../../src/lib/db/pool.ts";

process.env.PLAYNEX_DB_HARNESS = "1";

const hasDb = isHappyPathAvailable();
const LOCK_KEY = 4248001;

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
  delete process.env.PLAYNEX_DB_HARNESS;
  await __endPoolForTests();
});

function request(): Request {
  return new Request("http://localhost/api/cron/pagos-tick", {
    method: "POST",
    headers: { authorization: "Bearer super-secret" },
  });
}

async function processingBy(workerId: string): Promise<number> {
  assert.ok(pool);
  const res = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM jobs WHERE status = 'processing' AND locked_by = $1`,
    [workerId],
  );
  return res.rows[0].n;
}

test("AC-OPS9/12: lock tomado ⇒ 200 { skipped: \"locked\" } sin expire ni poll", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const before = await processingBy("pagos-tick");
  const holder = await pool.connect();
  try {
    await holder.query("SELECT pg_advisory_lock($1)", [LOCK_KEY]);
    const res = await POST(request());
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { skipped: "locked" });
    assert.equal(await processingBy("pagos-tick"), before);
  } finally {
    await holder.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]);
    holder.release();
  }
});

test("AC-OPS13: la corrida que entra ejecuta expire y poll (sweep intacto)", { skip: !hasDb }, async () => {
  const res = await POST(request());
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok("data" in body, JSON.stringify(body));
  assert.deepEqual(Object.keys(body.data).sort(), ["expire", "poll"]);
  assert.equal(typeof body.data.expire.claimed, "number");
  assert.equal(typeof body.data.poll.scanned, "number");
});

test("AC-OPS12: el lock queda libre después de la corrida", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const free = await pool.query<{ got: boolean }>(
    "SELECT pg_try_advisory_lock($1) AS got",
    [LOCK_KEY],
  );
  assert.equal(free.rows[0].got, true);
  await pool.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]);
});
