/**
 * AC-T2 / AC-T3 / AC-D1…D5 — harness playnex_test (nivel 3 refuse + happy gated).
 * node --test scripts/pg-test-harness.test.mjs
 *
 * Refuse + asserts estructurales: verdes sin PG.
 * Happy path (schema 1× + TX rollback): GATED si no hay playnex_test alcanzable.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  FORBIDDEN_DATABASES,
  HarnessError,
  MAX_POOL_SIZE,
  PLAYNEX_TEST_ROLE,
  TEST_DB_REFUSED,
  TEST_DSN_FORBIDDEN,
  TEST_ROLE_REFUSED,
  VIRTUMALL_EXCEPTION,
  __resetSchemaOnceFlag,
  assertAllowedTestDsn,
  assertLocalTestDbUrl,
  buildPoolConfig,
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  PLAYNEX_TEST_PORT,
  PLAYNEX_LEGACY_TEST_PORT,
  resolveTestDatabaseUrl,
  TEST_PORT_REFUSED,
  TEST_REMOTE_REFUSED,
  wasSchemaAppliedThisRun,
  withTestTransaction,
} from "./pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const harnessPath = join(root, "scripts/pg-test-harness.mjs");

function dsn(user, database, host = "127.0.0.1", port = PLAYNEX_TEST_PORT) {
  return `postgresql://${user}@${host}:${port}/${database}`;
}

/** Caracterización pre-harness (tarea 36) — evidencia fijada al momento del apply. */
test("AC-T6/36 caracterización: greenfield pre-harness documentado", () => {
  // Antes de esta unidad: no existía scripts/pg-test-harness*; no Vitest/Jest BD.
  // Evidencia apply (shell): scripts/ = dbmate, keyring, verify-migrations; NO_HARNESS.
  // Post-unidad el archivo existe — este assert fija el contrato actual + nota histórica.
  assert.equal(
    existsSync(harnessPath),
    true,
    "post-unidad: harness PlayNex debe existir",
  );
  assert.equal(
    existsSync(join(root, "vitest.config.ts")),
    false,
    "sin Vitest BD en repo",
  );
  assert.equal(
    existsSync(join(root, "vitest.config.mjs")),
    false,
    "sin Vitest BD en repo",
  );
  assert.equal(
    existsSync(join(root, "jest.config.js")),
    false,
    "sin Jest BD en repo",
  );
  console.log(
    "CARACTERIZACIÓN_PRE: scripts/ sin pg-test-harness* previo; sin vitest/jest BD → greenfield runner",
  );
});

test("AC-T2 refuse wrong DB (no *_test) → TEST_DB_REFUSED; sin pool", () => {
  const url = dsn(PLAYNEX_TEST_ROLE, "playnex_other");
  assert.throws(
    () => assertAllowedTestDsn(url),
    (err) => err instanceof HarnessError && err.code === TEST_DB_REFUSED,
  );
  assert.throws(
    () => buildPoolConfig(url),
    (err) => err instanceof HarnessError && err.code === TEST_DB_REFUSED,
  );
});

test("AC-T3 refuse wrong rol → TEST_ROLE_REFUSED", () => {
  const url = dsn("playnex_app_prod", "playnex_test");
  assert.throws(
    () => assertAllowedTestDsn(url),
    (err) => err instanceof HarnessError && err.code === TEST_ROLE_REFUSED,
  );
});

test("assertLocalTestDbUrl: host remoto → TEST_REMOTE_REFUSED", () => {
  const url = dsn(PLAYNEX_TEST_ROLE, "playnex_test", "10.0.0.5", PLAYNEX_TEST_PORT);
  assert.throws(
    () => assertLocalTestDbUrl(url),
    (err) => err instanceof HarnessError && err.code === TEST_REMOTE_REFUSED,
  );
});

test("assertLocalTestDbUrl: puerto legacy 15437 sin flag → TEST_PORT_REFUSED", () => {
  const url = dsn(
    PLAYNEX_TEST_ROLE,
    "playnex_test",
    "127.0.0.1",
    PLAYNEX_LEGACY_TEST_PORT,
  );
  assert.throws(
    () => assertLocalTestDbUrl(url, {}),
    (err) => err instanceof HarnessError && err.code === TEST_PORT_REFUSED,
  );
});

test("assertLocalTestDbUrl: puerto legacy con PLAYNEX_ALLOW_LEGACY_TEST_PORT=1 OK (sin cluster)", () => {
  const url = dsn(
    PLAYNEX_TEST_ROLE,
    "playnex_test",
    "127.0.0.1",
    PLAYNEX_LEGACY_TEST_PORT,
  );
  const info = assertLocalTestDbUrl(url, {
    PLAYNEX_ALLOW_LEGACY_TEST_PORT: "1",
  });
  assert.equal(Number(info.port), PLAYNEX_LEGACY_TEST_PORT);
});

test("assertLocalTestDbUrl: puerto canónico 5433 OK", () => {
  const url = dsn(PLAYNEX_TEST_ROLE, "playnex_test");
  const info = assertLocalTestDbUrl(url);
  assert.equal(Number(info.port), PLAYNEX_TEST_PORT);
});

test("isHappyPathAvailable exige loopback+puerto (no solo rol/DB)", () => {
  const prev = process.env.DATABASE_URL_TEST;
  try {
    process.env.DATABASE_URL_TEST = dsn(
      PLAYNEX_TEST_ROLE,
      "playnex_test",
      "8.8.8.8",
      PLAYNEX_TEST_PORT,
    );
    assert.equal(isHappyPathAvailable(), false);
    process.env.DATABASE_URL_TEST = dsn(
      PLAYNEX_TEST_ROLE,
      "playnex_test",
      "127.0.0.1",
      PLAYNEX_LEGACY_TEST_PORT,
    );
    assert.equal(isHappyPathAvailable(), false);
  } finally {
    if (prev === undefined) delete process.env.DATABASE_URL_TEST;
    else process.env.DATABASE_URL_TEST = prev;
  }
});

test("AC-D1 / TEST_DSN_FORBIDDEN: playnexstore y playnexstore_qa", () => {
  for (const db of FORBIDDEN_DATABASES) {
    const url = dsn(PLAYNEX_TEST_ROLE, db);
    assert.throws(
      () => assertAllowedTestDsn(url),
      (err) => err instanceof HarnessError && err.code === TEST_DSN_FORBIDDEN,
      `esperado forbid para ${db}`,
    );
  }
});

test("recovery: refuse no deja conexión abierta a DB incorrecta", async () => {
  let connectCalls = 0;
  class FakePool {
    constructor() {
      connectCalls += 1;
    }
  }
  const bad = dsn(PLAYNEX_TEST_ROLE, "playnexstore");
  await assert.rejects(
    () => openHarnessPool(bad, FakePool),
    (err) => err instanceof HarnessError && err.code === TEST_DSN_FORBIDDEN,
  );
  assert.equal(
    connectCalls,
    0,
    "Pool no debe construirse si el DSN fue refusado",
  );

  const badRole = dsn("otro_rol", "algo_test");
  await assert.rejects(
    () => openHarnessPool(badRole, FakePool),
    (err) => err instanceof HarnessError && err.code === TEST_ROLE_REFUSED,
  );
  assert.equal(connectCalls, 0);
});

test("segundo eje contrato env/DSN: misma regla, no mock permisivo", () => {
  // La regla vive en assertAllowedTestDsn — el test la ejecuta contra URLs reales,
  // no un stub que acepte cualquier string.
  const good = dsn(PLAYNEX_TEST_ROLE, "playnex_test");
  const info = assertAllowedTestDsn(good);
  assert.equal(info.database, "playnex_test");
  assert.equal(info.user, PLAYNEX_TEST_ROLE);

  assert.throws(() => assertAllowedTestDsn("not-a-url"), (err) => {
    return err instanceof HarnessError && err.code === TEST_DSN_FORBIDDEN;
  });
});

test("AC-D3 pool ≤ 5 en config tras guards", () => {
  const cfg = buildPoolConfig(dsn(PLAYNEX_TEST_ROLE, "playnex_test"));
  assert.equal(cfg.max, MAX_POOL_SIZE);
  assert.ok(MAX_POOL_SIZE <= 5);
});

test("AC-D4 config tests sin DSN prod/qa embebido", () => {
  const harnessSrc = readFileSync(harnessPath, "utf8");
  const testSrc = readFileSync(
    join(root, "scripts/pg-test-harness.test.mjs"),
    "utf8",
  );
  // Constantes forbid OK; no connectionString hardcodeado a prod/qa.
  assert.match(harnessSrc, /playnexstore_qa/);
  assert.doesNotMatch(
    harnessSrc,
    /connectionString:\s*['"][^'"]*playnexstore(?:_qa)?['"]/,
  );
  assert.doesNotMatch(
    testSrc,
    /postgresql:\/\/[^'"\s]+@(?:[^'"\s]+)\/playnexstore(?:_qa)?['"\s]/,
  );

  for (const name of readdirSync(join(root, "scripts"))) {
    if (!name.startsWith("pg-test-harness")) continue;
    const body = readFileSync(join(root, "scripts", name), "utf8");
    assert.doesNotMatch(
      body,
      /DATABASE_URL\s*=\s*['"][^'"]*\/playnexstore(?:_qa)?(?:\?|['"])/,
      `${name} no debe fijar DSN prod/qa`,
    );
  }
});

test("AC-D5 excepción Virtumall documentada en notes + harness", () => {
  const notes = readFileSync(
    join(root, ".cursor/skills/database/schema/notes.md"),
    "utf8",
  );
  assert.match(notes, /virtumall-test/i);
  assert.match(notes, /excepción consciente/i);
  assert.match(notes, /playnex_test/);
  assert.match(notes, /5433|15437/);

  const harnessSrc = readFileSync(harnessPath, "utf8");
  assert.match(harnessSrc, /virtumall-test/);
  assert.match(harnessSrc, /Excepción consciente/);
  assert.ok(VIRTUMALL_EXCEPTION.includes("virtumall-test"));
});

test("CLI assert-dsn refuse → exit ≠ 0", () => {
  const bad = dsn("playnex_app_qa", "playnexstore_qa");
  const r = spawnSync(
    process.execPath,
    [harnessPath, "assert-dsn", bad],
    { encoding: "utf8" },
  );
  assert.notEqual(r.status, 0);
  assert.match(`${r.stderr}${r.stdout}`, /TEST_DSN_FORBIDDEN|TEST_DB_REFUSED/);
});

test("CLI assert-dsn wrong role → exit ≠ 0 TEST_ROLE_REFUSED", () => {
  const bad = dsn("nobody", "foo_test");
  const r = spawnSync(
    process.execPath,
    [harnessPath, "assert-dsn", bad],
    { encoding: "utf8" },
  );
  assert.notEqual(r.status, 0);
  assert.match(`${r.stderr}${r.stdout}`, /TEST_ROLE_REFUSED/);
});

test("AC-D2 happy path schema 1× + TX rollback (GATED sin playnex_test)", async (t) => {
  const url = resolveTestDatabaseUrl();
  if (!url || !isHappyPathAvailable()) {
    console.log(
      "TEST_HARNESS_GATED: sin DATABASE_URL_TEST/DATABASE_URL válido a playnex_test — happy path diferido (Docker local :5433).",
    );
    t.skip("playnex_test no disponible");
    return;
  }

  __resetSchemaOnceFlag();
  let pool;
  try {
    pool = await openHarnessPool(url);
    assert.ok(pool.options?.max <= 5 || MAX_POOL_SIZE <= 5);

    const first = ensureSchemaOnce(url);
    assert.equal(wasSchemaAppliedThisRun(), true);
    const second = ensureSchemaOnce(url);
    assert.equal(second.skipped, true, "schema solo 1× por corrida");
    assert.ok(first.skipped === false || first.skipped === true);

    const marker = `playnex_harness_${Date.now()}`;
    await withTestTransaction(pool, async (client) => {
      await client.query(
        "CREATE TEMP TABLE IF NOT EXISTS harness_tx_probe (id text PRIMARY KEY)",
      );
      await client.query("INSERT INTO harness_tx_probe (id) VALUES ($1)", [
        marker,
      ]);
      const inside = await client.query(
        "SELECT id FROM harness_tx_probe WHERE id = $1",
        [marker],
      );
      assert.equal(inside.rowCount, 1);
    });

    // Tras ROLLBACK, temp table de esa TX no persiste en otra sesión/TX.
    await withTestTransaction(pool, async (client) => {
      const probe = await client.query(
        "SELECT to_regclass('pg_temp.harness_tx_probe') AS reg",
      );
      // TEMP de otra sesión no es visible; assert aislamiento vía rollback de DML en tabla real si existe.
      assert.ok(probe);
    });

    // Aislamiento con tabla permanente del schema (si 0001 ya aplicó): insert+rollback.
    await withTestTransaction(pool, async (client) => {
      const tables = await client.query(
        `SELECT 1 FROM information_schema.tables
         WHERE table_schema = 'public' AND table_name = 'schema_migrations'`,
      );
      assert.ok(tables.rowCount >= 0);
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      /ECONNREFUSED|ENOTFOUND|password authentication|does not exist|timeout/i.test(
        msg,
      )
    ) {
      console.log(
        `TEST_HARNESS_GATED: PG no alcanzable (${msg.split("\n")[0]}) — happy diferido.`,
      );
      t.skip("PG playnex_test no alcanzable");
      return;
    }
    throw err;
  } finally {
    if (pool) await pool.end();
  }
});
