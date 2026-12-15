/**
 * AC-PG-06/07/13 — `pg-test-db`: nombres y reglas de borrado (tests puros, sin BD).
 * node --test scripts/pg-test-db.test.mjs
 *
 * El caso con PG local real (`ensure` idempotente) vive en pg-test-db.integration.test.mjs,
 * que corre en "gatesSensibles" del recibo: unit no depende de Docker.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assertDroppable, resolveDbArg } from "./pg-test-db.mjs";
import { PLAYNEX_TEST_DB } from "./pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const bin = join(root, "scripts/pg-test-db.mjs");

test("AC-PG-06 nombre completo válido pasa; slug corto se expande", () => {
  assert.equal(resolveDbArg("playnex_cuenta_test"), "playnex_cuenta_test");
  assert.equal(resolveDbArg("playnex_test"), "playnex_test");
  assert.equal(resolveDbArg("cuenta"), "playnex_cuenta_test");
  assert.equal(resolveDbArg("playnex-cuenta"), "playnex_cuenta_test");
  assert.throws(() => resolveDbArg("playnexstore"), /nombre inválido/);
});

test("AC-PG-13 drop exige --yes; playnex_test exige --force-dev + --confirm", () => {
  assert.throws(() => assertDroppable("playnex_x_test", { yes: false, forceDev: false }), /--yes/);
  assert.equal(assertDroppable("playnex_x_test", { yes: true, forceDev: false }), "playnex_x_test");

  assert.throws(
    () => assertDroppable(PLAYNEX_TEST_DB, { yes: true, forceDev: false }),
    /base del DEV/,
  );
  assert.throws(
    () => assertDroppable(PLAYNEX_TEST_DB, { yes: true, forceDev: true, confirm: "otra" }),
    /base del DEV/,
  );
  assert.equal(
    assertDroppable(PLAYNEX_TEST_DB, {
      yes: true,
      forceDev: true,
      confirm: PLAYNEX_TEST_DB,
    }),
    PLAYNEX_TEST_DB,
  );
});

test("CLI drop sin --yes → exit ≠ 0", () => {
  const r = spawnSync(process.execPath, [bin, "drop", "playnex_x_test"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.notEqual(r.status, 0);
  assert.match(`${r.stderr}${r.stdout}`, /--yes/);
});
// El caso con PG local real ("AC-PG-06 ensure es idempotente") vive en
// scripts/pg-test-db.integration.test.mjs y corre en gatesSensibles del recibo:
// unit no depende de Docker.
