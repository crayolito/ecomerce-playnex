import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  assertAllowedTestDsn,
  assertLocalTestDbUrl,
  assertTestClusterIdentity,
  createEphemeralTestDatabase,
  dropEphemeralTestDatabase,
  isHappyPathAvailable,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const migrationPath = join(root, "db/migrations/0002_sessions.sql");

test("AC-S4.1 archivo 0002", () => {
  assert.equal(existsSync(migrationPath), true);
  const sql = readFileSync(migrationPath, "utf8");
  assert.match(sql, /CREATE TABLE sessions/);
  assert.match(sql, /purge_expired_sessions/);
  assert.match(sql, /migrate:down/);
});

test("AC-S4.1 apply/rollback gated", async (t) => {
  if (!isHappyPathAvailable()) {
    console.log("MIGRATION_0002_GATED: sin playnex_test — P3.");
    t.skip("playnex_test no disponible");
    return;
  }
  const base = resolveTestDatabaseUrl();
  assert.ok(base);
  assertAllowedTestDsn(base);
  assertLocalTestDbUrl(base);
  assertTestClusterIdentity(base);
  const { url } = await createEphemeralTestDatabase("mig0002");
  try {
    for (const cmd of ["up", "down", "up"]) {
      const r: SpawnSyncReturns<string> = spawnSync(process.execPath, [join(root, "scripts/dbmate.mjs"), cmd], {
        cwd: root,
        env: { ...process.env, DATABASE_URL: url, DBMATE_DATABASE_URL: url },
        encoding: "utf8",
      });
      assert.equal(r.status, 0, r.stderr || r.stdout);
    }
  } finally {
    await dropEphemeralTestDatabase(url);
  }
});
