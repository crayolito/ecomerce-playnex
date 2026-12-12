/**
 * U11 — lock de email-tick (AC-OPS9, 12, 29): tomado en el handler, worker en la
 * misma conexión. Con el lock de otra conexión ⇒ 200 { skipped: "locked" } y
 * cero filas tocadas. Tras una corrida normal el lock queda libre.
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
import { POST } from "../../src/app/api/internal/jobs/email-tick/route.ts";
import { __endPoolForTests } from "../../src/lib/db/pool.ts";

process.env.PLAYNEX_DB_HARNESS = "1";

const hasDb = isHappyPathAvailable();
const LOCK_KEY = 4247001;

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
  return new Request("http://localhost/api/internal/jobs/email-tick", {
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

test("AC-OPS9/12: lock de otra sesión ⇒ 200 { skipped: \"locked\" } sin trabajo", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const before = await processingBy("email-tick");
  const holder = await pool.connect();
  try {
    await holder.query("SELECT pg_advisory_lock($1)", [LOCK_KEY]);
    const res = await POST(request());
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { skipped: "locked" });
    assert.equal(await processingBy("email-tick"), before);
  } finally {
    await holder.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]);
    holder.release();
  }
});

test("AC-OPS12: tras la corrida normal el lock queda libre", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const res = await POST(request());
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok("data" in body || body.skipped === "locked");

  const free = await pool.query<{ got: boolean }>(
    "SELECT pg_try_advisory_lock($1) AS got",
    [LOCK_KEY],
  );
  assert.equal(free.rows[0].got, true);
  await pool.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]);
});
