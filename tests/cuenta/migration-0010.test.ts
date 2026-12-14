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
const migrationPath = join(root, "db/migrations/0010_cuenta.sql");

test("AC-M1 archivo 0010 con tabla, índices, purga y down idempotente", () => {
  assert.equal(existsSync(migrationPath), true);
  const sql = readFileSync(migrationPath, "utf8");
  assert.match(sql, /CREATE TABLE user_tokens/);
  assert.match(sql, /purpose IN \('email_verify', 'password_reset'\)/);
  assert.match(sql, /uq_user_tokens_token_hash/);
  assert.match(sql, /uq_user_tokens_one_pending/);
  assert.match(sql, /purge_expired_user_tokens/);
  assert.match(sql, /REVOKE DELETE, TRUNCATE ON TABLE user_tokens/);
  assert.match(sql, /DROP TABLE IF EXISTS user_tokens/);
  assert.match(sql, /migrate:down/);
  // Aditiva: no borra tablas existentes ni usa CASCADE.
  assert.equal(/DROP TABLE (?!IF EXISTS user_tokens)/.test(sql), false);
  assert.equal(/ON DELETE CASCADE/.test(sql), false);
});

test("AC-M2 AC-M3 apply/rollback/apply gated en playnex_test", async (t) => {
  if (!isHappyPathAvailable()) {
    console.log("MIGRATION_0010_GATED: sin playnex_test — P3.");
    t.skip("playnex_test no disponible");
    return;
  }
  const base = resolveTestDatabaseUrl();
  assert.ok(base);
  assertAllowedTestDsn(base);
  assertLocalTestDbUrl(base);
  assertTestClusterIdentity(base);
  const { url } = await createEphemeralTestDatabase("mig0010");
  try {
    for (const cmd of ["up", "down", "up"]) {
      const r: SpawnSyncReturns<string> = spawnSync(
        process.execPath,
        [join(root, "scripts/dbmate.mjs"), cmd],
        {
          cwd: root,
          env: { ...process.env, DATABASE_URL: url, DBMATE_DATABASE_URL: url },
          encoding: "utf8",
        },
      );
      assert.equal(r.status, 0, r.stderr || r.stdout);
    }
  } finally {
    await dropEphemeralTestDatabase(url);
  }
});
