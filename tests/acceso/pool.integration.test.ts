import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isHappyPathAvailable, resolveTestDatabaseUrl, openHarnessPool, ensureSchemaOnce,
} from "../../scripts/pg-test-harness.mjs";
import { __resetPoolForTests, getPool, POOL_MAX } from "../../src/lib/db/pool.ts";

test("AC-S1.5 SELECT 1 gated", async (t) => {
  if (!isHappyPathAvailable()) {
    console.log("POOL_SELECT1_GATED: sin playnex_test — P3.");
    t.skip("playnex_test no disponible");
    return;
  }
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  __resetPoolForTests();
  const pool = getPool({ NODE_ENV: "test", DATABASE_URL: url, PLAYNEX_DB_HARNESS: "1" });
  try {
    assert.equal((await pool.query("SELECT 1 AS n")).rows[0].n, 1);
    assert.ok(POOL_MAX <= 5);
  } finally {
    await pool.end();
    __resetPoolForTests();
  }
});

test("sanity harness", async (t) => {
  if (!isHappyPathAvailable()) { t.skip("playnex_test no disponible"); return; }
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  const pool = await openHarnessPool(url);
  try { assert.equal((await pool.query("SELECT 1 AS n")).rows[0].n, 1); }
  finally { await pool.end(); }
});
