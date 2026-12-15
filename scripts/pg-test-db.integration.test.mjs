/**
 * AC-PG-06 — `pg-test-db ensure` idempotente contra PG local real.
 * node --test scripts/pg-test-db.integration.test.mjs
 *
 * Necesita Docker (contenedor canónico en 127.0.0.1:5433): corre en "gatesSensibles"
 * del recibo, nunca en "gates". Con PLAYNEX_REQUIRE_DB=1 (como lo corre el gate) es
 * fail-closed: sin PG local, rojo — no skip.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isHappyPathAvailable, resolveTestDatabaseUrl } from "./pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const bin = join(root, "scripts/pg-test-db.mjs");

test("AC-PG-06 ensure es idempotente (PG local alcanzable)", async (t) => {
  const url = resolveTestDatabaseUrl();
  if (!url || !isHappyPathAvailable()) {
    if (process.env.PLAYNEX_REQUIRE_DB === "1") {
      assert.fail("PLAYNEX_REQUIRE_DB=1: sin PG local para probar ensure — fail-closed.");
    }
    t.skip("PG local no disponible");
    return;
  }

  const name = "playnex_idempotente_test";
  const run = () =>
    spawnSync(process.execPath, [bin, "ensure", name], {
      cwd: root,
      encoding: "utf8",
      env: process.env,
    });

  const first = run();
  assert.equal(first.status, 0, `${first.stdout}\n${first.stderr}`);
  const second = run();
  assert.equal(second.status, 0, `${second.stdout}\n${second.stderr}`);
  assert.match(second.stdout, /ya existía/);

  const drop = spawnSync(process.execPath, [bin, "drop", name, "--yes", "--force"], {
    cwd: root,
    encoding: "utf8",
    env: process.env,
  });
  assert.equal(drop.status, 0, `${drop.stdout}\n${drop.stderr}`);
});
