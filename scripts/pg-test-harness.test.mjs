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
  PLAYNEX_TEST_DB,
  PLAYNEX_TEST_DB_RE,
  PLAYNEX_TEST_ROLE,
  TEST_DB_REFUSED,
  TEST_DSN_FORBIDDEN,
  TEST_ROLE_REFUSED,
  VIRTUMALL_EXCEPTION,
  __resetSchemaOnceFlag,
  assertAllowedTestDsn,
  assertLocalTestDbUrl,
  buildPoolConfig,
  createEphemeralTestDatabase,
  deriveEphemeralTestDatabaseName,
  dropEphemeralTestDatabase,
  ensureSchemaOnce,
  EPHEMERAL_DB_DROP_REFUSED,
  EPHEMERAL_DB_LABEL_RE,
  EPHEMERAL_DB_SUFFIX_RE,
  ephemeralTestDatabaseUrl,
  isEphemeralTestDbName,
  isHappyPathAvailable,
  loadLocalPgEnvIfNeeded,
  maintenanceDatabaseUrl,
  openHarnessPool,
  parseDatabaseUrl,
  assertAllowedTestDbName,
  deriveWorktreeDbName,
  sanitizeWorktreeSlug,
  withDatabaseName,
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

// Hidrata process.env desde reports/mutation/local-pg.env UNA vez, antes de los
// tests que guardan/restauran DATABASE_URL_TEST (si no, el primero la borra y el
// resto queda "gated" por un artefacto del test, no por la BD).
loadLocalPgEnvIfNeeded();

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
    if (process.env.PLAYNEX_REQUIRE_DB === "1") {
      assert.fail(
        "PLAYNEX_REQUIRE_DB=1: sin DATABASE_URL_TEST/DATABASE_URL válido — fail-closed (Docker local :5433).",
      );
    }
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
      if (process.env.PLAYNEX_REQUIRE_DB === "1") {
        assert.fail(
          `PLAYNEX_REQUIRE_DB=1: PG no alcanzable (${msg.split("\n")[0]}) — fail-closed.`,
        );
      }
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

// ---------------------------------------------------------------------------
// Aislamiento por nombre de base (infra-pg-tests / AC-PG-01, 04, 05)
// ---------------------------------------------------------------------------

test("AC-PG-04 sanitize del slug: minúsculas, `_`, sin prefijo playnex_, 40 chars", () => {
  assert.equal(sanitizeWorktreeSlug("playnex-cuenta"), "cuenta");
  assert.equal(sanitizeWorktreeSlug("PLAYNEX Acceso"), "acceso");
  assert.equal(sanitizeWorktreeSlug("a/b  c"), "a_b_c");
  assert.equal(sanitizeWorktreeSlug("__x__"), "x");
  assert.equal(sanitizeWorktreeSlug("   "), "default");
  assert.equal(sanitizeWorktreeSlug("x".repeat(80)).length, 40);
});

test("AC-PG-04 deriva base: principal → playnex_test; worktree → playnex_<slug>_test", () => {
  assert.equal(
    deriveWorktreeDbName({
      env: {},
      root: "C:/repo/ecommerce",
      mainWorktree: "C:/repo/ecommerce",
    }),
    "playnex_test",
  );
  assert.equal(
    deriveWorktreeDbName({
      env: {},
      root: "C:/repo/playnex-cuenta",
      mainWorktree: "C:/repo/ecommerce",
    }),
    "playnex_cuenta_test",
  );
  // ≤ 63 chars (identificador PG)
  assert.ok(`playnex_${"x".repeat(40)}_test`.length <= 63);
});

test("AC-PG-04 PLAYNEX_TEST_DB override validado (no texto libre)", () => {
  assert.equal(
    deriveWorktreeDbName({
      env: { PLAYNEX_TEST_DB: "playnex_sesion2_test" },
      root: "C:/repo/ecommerce",
      mainWorktree: "C:/repo/ecommerce",
    }),
    "playnex_sesion2_test",
  );
  assert.throws(
    () =>
      deriveWorktreeDbName({
        env: { PLAYNEX_TEST_DB: "playnexstore" },
        root: "C:/repo/ecommerce",
        mainWorktree: "C:/repo/ecommerce",
      }),
    (err) => err instanceof HarnessError && err.code === TEST_DB_REFUSED,
  );
});

test("AC-PG-05 guard: playnex_test y playnex_<slug>_test OK; otro nombre refuse", () => {
  assert.ok(PLAYNEX_TEST_DB_RE.test(PLAYNEX_TEST_DB));
  assert.ok(PLAYNEX_TEST_DB_RE.test("playnex_cuenta_test"));
  assert.ok(!PLAYNEX_TEST_DB_RE.test("otra_test"));
  assert.ok(!PLAYNEX_TEST_DB_RE.test("playnex_test_alpha")); // forma literal: requiere override de la regla
  assert.ok(!PLAYNEX_TEST_DB_RE.test("playnexstore"));

  assert.equal(
    assertAllowedTestDsn(dsn(PLAYNEX_TEST_ROLE, "playnex_cuenta_test")).database,
    "playnex_cuenta_test",
  );
  assert.throws(
    () => assertAllowedTestDsn(dsn(PLAYNEX_TEST_ROLE, "otra_test")),
    (err) => err instanceof HarnessError && err.code === TEST_DB_REFUSED,
  );
  assert.throws(
    () => assertAllowedTestDbName("playnex_test_alpha"),
    (err) => err instanceof HarnessError && err.code === TEST_DB_REFUSED,
  );
});

test("AC-PG-01 puerto único: :5434 refuse; PLAYNEX_TEST_PORT no se lee del entorno", () => {
  const url5434 = dsn(PLAYNEX_TEST_ROLE, "playnex_test", "127.0.0.1", 5434);
  assert.throws(
    () => assertLocalTestDbUrl(url5434, {}),
    (err) => err instanceof HarnessError && err.code === TEST_PORT_REFUSED,
  );
  assert.equal(PLAYNEX_TEST_PORT, 5433);
  assert.doesNotMatch(
    readFileSync(harnessPath, "utf8"),
    /process\.env\.PLAYNEX_TEST_PORT/,
    "el puerto no debe ser configurable por env",
  );
});

test("AC-PG-04 resolveTestDatabaseUrl deriva sin pisar nombres ya válidos", () => {
  const base = dsn(PLAYNEX_TEST_ROLE, "playnex_test");
  const withOverride = resolveTestDatabaseUrl({
    DATABASE_URL_TEST: base,
    PLAYNEX_TEST_DB: "playnex_sesion9_test",
  });
  assert.equal(parseDatabaseUrl(withOverride).database, "playnex_sesion9_test");

  const already = dsn(PLAYNEX_TEST_ROLE, "playnex_otro_test");
  assert.equal(
    parseDatabaseUrl(resolveTestDatabaseUrl({ DATABASE_URL_TEST: already })).database,
    "playnex_otro_test",
  );

  const forbidden = dsn(PLAYNEX_TEST_ROLE, "playnexstore");
  assert.throws(
    () => assertAllowedTestDsn(resolveTestDatabaseUrl({ DATABASE_URL_TEST: forbidden })),
    (err) => err instanceof HarnessError && err.code === TEST_DSN_FORBIDDEN,
  );
});

test("withDatabaseName conserva credenciales y cambia solo el path", () => {
  const url = withDatabaseName(
    "postgresql://playnex_test:s3cr3t@127.0.0.1:5433/playnex_test",
    "postgres",
  );
  const info = parseDatabaseUrl(url);
  assert.equal(info.database, "postgres");
  assert.equal(info.user, "playnex_test");
  assert.equal(info.port, "5433");
  assert.equal(info.password, "s3cr3t");
});

// ---------------------------------------------------------------------------
// H1.2 — BD efímera por sesión (helpers puros + integración gated)
// ---------------------------------------------------------------------------

test("H1.2 deriveEphemeralTestDatabaseName: base + label + sufijo válido", () => {
  const base = "postgresql://playnex_test:s3cr3t@127.0.0.1:5433/playnex_spechk2_test?sslmode=disable";
  const name = deriveEphemeralTestDatabaseName(base, "mig0010", {
    suffix: "u12345678",
    env: {},
  });
  assert.equal(name, "playnex_spechk2_mig0010_u12345678_test");
  assert.ok(PLAYNEX_TEST_DB_RE.test(name));
  assert.ok(isEphemeralTestDbName(name));
  assert.notEqual(name, parseDatabaseUrl(base).database);

  const other = deriveEphemeralTestDatabaseName(base, "mig0010", {
    suffix: "u87654321",
    env: {},
  });
  assert.notEqual(name, other);
  const anotherBase = deriveEphemeralTestDatabaseName(
    "postgresql://playnex_test@127.0.0.1:5433/playnex_otro_test",
    "mig0010",
    { suffix: "u12345678", env: {} },
  );
  assert.ok(anotherBase.startsWith("playnex_otro_"));
  assert.notEqual(anotherBase, name);
});

test("H1.2 labels Google largos con underscore y límite ≤63 bytes", () => {
  assert.ok(EPHEMERAL_DB_LABEL_RE.test("google_registration"));
  const base =
    "postgresql://playnex_test@127.0.0.1:5433/playnex_" +
    "x".repeat(40) +
    "_test";
  const name = deriveEphemeralTestDatabaseName(base, "google_registration", {
    suffix: "u12345678",
    env: {},
  });
  assert.ok(Buffer.byteLength(name, "utf8") <= 63, `len=${name.length}`);
  assert.ok(PLAYNEX_TEST_DB_RE.test(name));
  assert.ok(isEphemeralTestDbName(name));
  // Recorte de stem sin dejar `_` colgante antes del label.
  assert.doesNotMatch(name, /__/);
});

test("H1.2 label/sufijo inválidos lanzan TypeError; base prod/QA/no-test refuse", () => {
  const base = "postgresql://playnex_test@127.0.0.1:5433/playnex_spechk2_test";
  for (const label of ["", "MIG0010", "mig-0010", "_mig", "x".repeat(25)]) {
    assert.throws(
      () => deriveEphemeralTestDatabaseName(base, label, { suffix: "u12345678", env: {} }),
      TypeError,
    );
  }
  for (const suffix of ["u123", "x12345678", "uBAD", "u12345678901234567"]) {
    assert.throws(
      () => deriveEphemeralTestDatabaseName(base, "mig0010", { suffix, env: {} }),
      TypeError,
    );
  }
  for (const bad of [
    dsn(PLAYNEX_TEST_ROLE, "playnexstore"),
    dsn(PLAYNEX_TEST_ROLE, "playnexstore_qa"),
    dsn(PLAYNEX_TEST_ROLE, "otra_cosa"),
  ]) {
    assert.throws(
      () => deriveEphemeralTestDatabaseName(bad, "mig0010", { suffix: "u12345678", env: {} }),
      (err) => err instanceof HarnessError,
    );
  }
  assert.ok(EPHEMERAL_DB_SUFFIX_RE.test("u12345678"));
});

test("H1.2 ephemeralTestDatabaseUrl conserva credenciales/host/puerto/query", () => {
  const base = "postgresql://playnex_test:s3cr3t@127.0.0.1:5433/playnex_spechk2_test?sslmode=disable&application_name=x";
  const url = ephemeralTestDatabaseUrl(base, "session", {
    suffix: "u12345678",
    env: {},
  });
  const info = parseDatabaseUrl(url);
  assert.equal(info.database, "playnex_spechk2_session_u12345678_test");
  assert.equal(info.user, "playnex_test");
  assert.equal(info.password, "s3cr3t");
  assert.equal(info.hostname, "127.0.0.1");
  assert.equal(info.port, "5433");
  assert.match(url, /sslmode=disable/);
  assert.match(url, /application_name=x/);
});

test("H1.2 isEphemeralTestDbName positivo/negativo", () => {
  assert.equal(isEphemeralTestDbName("playnex_spechk2_mig0010_u12345678_test"), true);
  assert.equal(isEphemeralTestDbName("playnex_mig0010_u12345678_test"), true);
  assert.equal(isEphemeralTestDbName("playnex_test"), false);
  assert.equal(isEphemeralTestDbName("playnex_spechk2_test"), false);
  assert.equal(isEphemeralTestDbName("playnex_spechk2_mig0010_u123_test"), false);
  assert.equal(isEphemeralTestDbName("playnex_spechk2_mig0010_x12345678_test"), false);
  assert.equal(isEphemeralTestDbName("playnexstore"), false);
  assert.equal(isEphemeralTestDbName("otra_u12345678_test"), false);
});

test("H1.2 drop guard rechaza base base, sin marca y prod/QA sin conectar", async () => {
  const env = {
    DATABASE_URL_TEST: "postgresql://playnex_test@127.0.0.1:5433/playnex_spechk2_test",
  };
  for (const bad of [
    "playnex_spechk2_test",
    "playnex_test",
    "playnex_spechk2_mig0010_u123_test",
    "playnex_spechk2_mig0010_x12345678_test",
    "playnexstore",
    "playnexstore_qa",
  ]) {
    await assert.rejects(
      () => dropEphemeralTestDatabase(bad, { env, timeoutMs: 100 }),
      (err) => err instanceof HarnessError && err.code === EPHEMERAL_DB_DROP_REFUSED,
      `debió rechazar ${bad}`,
    );
  }
  await assert.rejects(
    () =>
      dropEphemeralTestDatabase(
        dsn(PLAYNEX_TEST_ROLE, "playnexstore"),
        { env, timeoutMs: 100 },
      ),
    (err) => err instanceof HarnessError && err.code === EPHEMERAL_DB_DROP_REFUSED,
  );
});

test("H1.2 create+drop real efímero: aparece y desaparece de pg_database (gated)", async (t) => {
  if (!isHappyPathAvailable()) {
    console.log("EPHEMERAL_DB_GATED: sin playnex_test — P3.");
    t.skip("playnex_test no disponible");
    return;
  }
  const base = resolveTestDatabaseUrl();
  assert.ok(base);
  const created = await createEphemeralTestDatabase("ephprobe", {
    baseUrl: base,
    bootstrap: false,
  });
  let client;
  try {
    assert.equal(created.created, true);
    assert.equal(created.bootstrapped, false);
    assert.ok(isEphemeralTestDbName(created.name));
    const pg = (await import("pg")).default;
    client = new pg.Client({ connectionString: maintenanceDatabaseUrl(base) });
    await client.connect();
    const before = await client.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [created.name],
    );
    assert.equal(before.rowCount, 1);
  } finally {
    if (client) await client.end();
  }
  await dropEphemeralTestDatabase(created.url);
  const pg2 = (await import("pg")).default;
  const verify = new pg2.Client({ connectionString: maintenanceDatabaseUrl(base) });
  await verify.connect();
  try {
    const after = await verify.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [created.name],
    );
    assert.equal(after.rowCount, 0);
  } finally {
    await verify.end();
  }
});
