import assert from "node:assert/strict";
import { test } from "node:test";
import {
  APP_DSN_FORBIDDEN, CONFIG_MISSING, DbConfigError, TEST_DB_REFUSED, TEST_DSN_FORBIDDEN,
  assertRuntimeDatabaseUrl, assertTestHarnessDsn, resolveAppDatabaseUrl,
} from "../../src/lib/db/dsn-guards.ts";

function dsn(user: string, database: string) {
  return `postgresql://${user}@127.0.0.1:5432/${database}`;
}

test("AC-S1.4 harness refuse prod/qa", () => {
  for (const db of ["playnexstore", "playnexstore_qa"]) {
    assert.throws(() => assertTestHarnessDsn(dsn("playnex_test", db)), (e: unknown) => e instanceof DbConfigError && e.code === TEST_DSN_FORBIDDEN);
  }
});
test("AC-S1.4 harness refuse no _test", () => {
  assert.throws(() => assertTestHarnessDsn(dsn("playnex_test", "playnex_other")), (e: unknown) => e instanceof DbConfigError && e.code === TEST_DB_REFUSED);
});
test("AC-S1.4 harness ok", () => {
  assert.equal(assertTestHarnessDsn(dsn("playnex_test", "playnex_test")).database, "playnex_test");
});
test("AC-S1.4 runtime refuse test db", () => {
  assert.throws(() => assertRuntimeDatabaseUrl(dsn("playnex_app_prod", "playnex_test"), { NODE_ENV: "production" }), (e: unknown) => e instanceof DbConfigError && e.code === APP_DSN_FORBIDDEN);
});
test("AC-S1.4 runtime ok", () => {
  assert.equal(assertRuntimeDatabaseUrl(dsn("playnex_app_prod", "playnexstore"), { NODE_ENV: "production" }).database, "playnexstore");
});
test("AC-S1.4 NODE_ENV=test refuse QA", () => {
  assert.throws(() => assertRuntimeDatabaseUrl(dsn("u", "playnexstore_qa"), { NODE_ENV: "test" }), (e: unknown) => e instanceof DbConfigError && e.code === TEST_DSN_FORBIDDEN);
});
test("AC-S1.2 CONFIG_MISSING", () => {
  assert.throws(() => resolveAppDatabaseUrl({}), (e: unknown) => e instanceof DbConfigError && e.code === CONFIG_MISSING);
});
