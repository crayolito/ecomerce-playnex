/**
 * AC-PG-17 — dos bases en el MISMO cluster/puerto, dos suites en paralelo.
 * node --test scripts/pg-test-isolation.test.mjs   (o `npm run test:pg-isolation`)
 *
 * Criterio: ambas suites exit 0, cada una ve SU base, los marcadores no se cruzan
 * y el cluster_name es el mismo. Fail-closed: sin PG local, falla (no skip).
 *
 * No entra en el recibo (corre dos suites completas); es la prueba de aceptación
 * del aislamiento por nombre de base.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  PLAYNEX_TEST_CLUSTER_NAME,
  assertAllowedTestDsn,
  assertLocalTestDbUrl,
  isHappyPathAvailable,
  parseDatabaseUrl,
  resolveTestDatabaseUrl,
  withDatabaseName,
} from "./pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DB_A = "playnex_iso_a_test";
const DB_B = "playnex_iso_b_test";

function runNode(args, env) {
  return new Promise((resolveRun) => {
    const child = spawn(process.execPath, args, {
      cwd: root,
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.on("data", (d) => (out += d.toString()));
    child.stderr.on("data", (d) => (out += d.toString()));
    child.on("close", (code) => resolveRun({ code, out }));
  });
}

function dbClient(url) {
  return import("pg").then(({ default: pg }) => {
    const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 });
    return client.connect().then(() => client);
  });
}

test("AC-PG-17 dos worktrees/bases en paralelo sin interferirse", async () => {
  const base = resolveTestDatabaseUrl();
  if (!base || !isHappyPathAvailable()) {
    assert.fail(
      "AC-PG-17 requiere PG local alcanzable (:5433, cluster_name=playnex-local-test) — fail-closed.",
    );
  }

  const urlA = withDatabaseName(base, DB_A);
  const urlB = withDatabaseName(base, DB_B);
  assertAllowedTestDsn(urlA);
  assertLocalTestDbUrl(urlA);

  try {
    for (const name of [DB_A, DB_B]) {
      const ensured = await runNode([join(root, "scripts/pg-test-db.mjs"), "ensure", name], {});
      assert.equal(ensured.code, 0, `ensure ${name}: ${ensured.out}`);
    }

    for (const name of [DB_A, DB_B]) {
      const dbUrl = withDatabaseName(base, name);
      const migrated = await runNode(
        [join(root, "scripts/pg-test-bootstrap.mjs")],
        { DATABASE_URL: dbUrl, DBMATE_DATABASE_URL: dbUrl },
      );
      assert.equal(migrated.code, 0, `bootstrap ${name}: ${migrated.out}`);
    }

    // Marcadores distintos ANTES de las suites: cada base ve solo el suyo.
    for (const [url, marker] of [
      [urlA, "A"],
      [urlB, "B"],
    ]) {
      const client = await dbClient(url);
      try {
        await client.query(
          "CREATE TABLE IF NOT EXISTS iso_probe (id text PRIMARY KEY, marker text NOT NULL)",
        );
        await client.query("INSERT INTO iso_probe (id, marker) VALUES ($1, $2)", [
          `probe-${marker}`,
          marker,
        ]);
        const rows = await client.query("SELECT marker FROM iso_probe ORDER BY marker");
        assert.deepEqual(
          rows.rows.map((r) => r.marker),
          [marker],
          `${parseDatabaseUrl(url).database} debe ver solo el marcador ${marker}`,
        );
      } finally {
        await client.end();
      }
    }

    const [checkout, acceso] = await Promise.all([
      runNode([join(root, "scripts/run-checkout-tests.mjs")], { PLAYNEX_TEST_DB: DB_A }),
      runNode([join(root, "scripts/run-acceso-tests.mjs")], { PLAYNEX_TEST_DB: DB_B }),
    ]);

    assert.equal(checkout.code, 0, `test:checkout (${DB_A}) falló:\n${checkout.out.slice(-4000)}`);
    assert.equal(acceso.code, 0, `test:acceso (${DB_B}) falló:\n${acceso.out.slice(-4000)}`);

    for (const [out, name] of [
      [checkout.out, DB_A],
      [acceso.out, DB_B],
    ]) {
      assert.ok(out.includes(`db=${name}`), `el guard debe imprimir db=${name}`);
    }

    // Mismo cluster para ambas bases.
    for (const url of [urlA, urlB]) {
      const client = await dbClient(url);
      try {
        const { rows } = await client.query("SHOW cluster_name");
        assert.equal(rows[0].cluster_name, PLAYNEX_TEST_CLUSTER_NAME);
      } finally {
        await client.end();
      }
    }
  } finally {
    for (const name of [DB_A, DB_B]) {
      await runNode([join(root, "scripts/pg-test-db.mjs"), "drop", name, "--yes", "--force"], {});
    }
  }
});
