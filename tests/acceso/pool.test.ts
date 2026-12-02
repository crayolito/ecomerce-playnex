import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CONFIG_MISSING, DbConfigError } from "../../src/lib/db/dsn-guards.ts";
import {
  POOL_CONNECTION_TIMEOUT_MS, POOL_IDLE_TIMEOUT_MS, POOL_MAX, STATEMENT_TIMEOUT_MS,
  __resetPoolForTests, buildAppPoolConfig, getPool,
} from "../../src/lib/db/pool.ts";
import { withTransaction } from "../../src/lib/db/with-transaction.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

test("AC-S1.1 server-only", () => {
  assert.match(readFileSync(join(root, "src/lib/db/pool.ts"), "utf8"), /import\s+['"]server-only['"]/);
  assert.match(readFileSync(join(root, "src/lib/db/with-transaction.ts"), "utf8"), /import\s+['"]server-only['"]/);
});
test("AC-S1.3 max timeouts", () => {
  const cfg = buildAppPoolConfig("postgresql://playnex_app_prod@127.0.0.1:5432/playnexstore", { NODE_ENV: "production" });
  assert.equal(cfg.max, POOL_MAX);
  assert.ok((cfg.max ?? 99) <= 5);
  assert.equal(cfg.connectionTimeoutMillis, POOL_CONNECTION_TIMEOUT_MS);
  assert.equal(cfg.idleTimeoutMillis, POOL_IDLE_TIMEOUT_MS);
  assert.equal(STATEMENT_TIMEOUT_MS, 15000);
  assert.match(String(cfg.options), /statement_timeout=15000/);
});
test("AC-S1.2 no env", () => {
  __resetPoolForTests();
  assert.throws(() => getPool({ NODE_ENV: "production" }), (e: unknown) => e instanceof DbConfigError && e.code === CONFIG_MISSING);
});
test("AC-S1.6 unique pool mock", () => {
  __resetPoolForTests();
  let n = 0;
  function FakePool(this: { config: unknown }, config: unknown) { this.config = config; n += 1; }
  const a = getPool({ NODE_ENV: "production", DATABASE_URL: "postgresql://playnex_app_prod@127.0.0.1:5432/playnexstore" }, FakePool as never);
  const b = getPool({ NODE_ENV: "production", DATABASE_URL: "postgresql://playnex_app_prod@127.0.0.1:5432/playnexstore" }, FakePool as never);
  assert.equal(a, b); assert.equal(n, 1); __resetPoolForTests();
});
test("AC-S1.7 withTransaction", async () => {
  __resetPoolForTests();
  const queries: string[] = [];
  const fakeClient = { query: async (sql: string) => { queries.push(sql); return { rows: [] }; }, release: () => {} };
  function FakePool(this: { connect: () => Promise<typeof fakeClient> }) { this.connect = async () => fakeClient; }
  getPool({ NODE_ENV: "production", DATABASE_URL: "postgresql://playnex_app_prod@127.0.0.1:5432/playnexstore" }, FakePool as never);
  assert.equal(await withTransaction(async (c) => { await c.query("SELECT 1"); return 42; }), 42);
  assert.deepEqual(queries.slice(0, 3), ["BEGIN", "SELECT 1", "COMMIT"]);
  __resetPoolForTests();
});
