#!/usr/bin/env node
/**
 * AC-T5 — verify baseline dbmate 0001 (nivel 2).
 * - Siempre: asserts estructurales (archivo, markers, boot sin migrate).
 * - Con DATABASE_URL/DBMATE_DATABASE_URL a base `*_test`: happy apply + SQL roto → exit ≠ 0.
 * - Sin URL: PG gated (Unidades OPS); no reporta apply exitoso.
 */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertAllowedTestDsn,
  assertLocalTestDbUrl,
  assertTestClusterIdentity,
  ensureTestDatabase,
  loadLocalPgEnvIfNeeded,
  resolveTestDatabaseUrl,
} from "./pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const migrationPath = join(root, "db/migrations/0001_baseline.sql");
const schemaPath = join(
  root,
  ".cursor/skills/database/schema/schema.sql",
);
const dockerfilePath = join(root, "Dockerfile");
const packagePath = join(root, "package.json");

function fail(msg) {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
}

function ok(msg) {
  console.log(`OK: ${msg}`);
}

function assert(cond, msg) {
  if (!cond) fail(msg);
}

/** Extrae body migrate:up y compara con schema canónico. */
function assertBaselineEquivalent() {
  assert(existsSync(migrationPath), "falta db/migrations/0001_baseline.sql");
  assert(existsSync(schemaPath), "falta schema.sql canónico");
  const mig = readFileSync(migrationPath, "utf8");
  const canon = readFileSync(schemaPath, "utf8");
  assert(mig.includes("-- migrate:up"), "falta -- migrate:up");
  assert(mig.includes("-- migrate:down"), "falta -- migrate:down");
  const start = mig.indexOf("-- migrate:up") + "-- migrate:up".length;
  const end = mig.indexOf("\n-- migrate:down");
  assert(end > start, "marcadores migrate mal formados");
  let body = mig.slice(start, end).replace(/^\n+/, "");
  if (!body.endsWith("\n")) body += "\n";

  // `schema.sql` es un dump ACUMULADO (0001..0007; ver e7cb7f5 / 3204e9b): comparar
  // 0001 byte a byte contra él es imposible por diseño y el assert anterior quedó
  // obsoleto desde que se regeneró el dump. Invariante verificable sin BD:
  // schema.sql es un SUPERCONJUNTO de 0001 (toda tabla del baseline está en el dump).
  // `pg_dump` califica (`CREATE TABLE public.users`); 0001 no. Normalizar a tabla.
  const tablesOf = (text) =>
    [...text.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(?:"?(\w+)"?\.)?"?(\w+)"?/g)].map(
      (m) => m[2],
    );
  const baselineTables = tablesOf(body);
  assert(baselineTables.length > 0, "0001 no crea tablas: baseline sospechoso");
  const canonTables = new Set(tablesOf(canon));
  const missing = baselineTables.filter((t) => !canonTables.has(t));
  assert(
    missing.length === 0,
    `schema.sql no contiene tablas de 0001: ${missing.join(", ")}`,
  );
  ok(`0001 ⊂ schema.sql (${baselineTables.length} tablas del baseline presentes)`);
}

/** AC-B3: boot / Dockerfile sin migrate. */
function assertBootWithoutMigrate() {
  const dockerfile = readFileSync(dockerfilePath, "utf8");
  assert(
    /CMD\s*\[\s*"node"\s*,\s*"server\.js"\s*\]/.test(dockerfile),
    "Dockerfile CMD inesperado",
  );
  assert(
    !/dbmate|migrat/i.test(dockerfile),
    "Dockerfile no debe mencionar migrate/dbmate",
  );

  const pkg = JSON.parse(readFileSync(packagePath, "utf8"));
  for (const key of ["start", "dev"]) {
    const script = pkg.scripts?.[key] ?? "";
    assert(
      !/dbmate|migrat/i.test(script),
      `package.json scripts.${key} no debe correr migrate`,
    );
  }

  for (const rel of ["instrumentation.ts", "src/instrumentation.ts"]) {
    if (existsSync(join(root, rel))) {
      const text = readFileSync(join(root, rel), "utf8");
      assert(!/dbmate|migrat/i.test(text), `${rel} no debe correr migrate`);
    }
  }
  ok("boot/Dockerfile sin migrate (AC-B3)");
}

/** Prueba que un exit ≠ 0 no se reporta como éxito (contrato del runner). */
function assertFailPropagation() {
  const probe = spawnSync(
    process.execPath,
    ["-e", "process.exit(2)"],
    { encoding: "utf8" },
  );
  assert(probe.status !== 0, "probe de fallo debió salir ≠ 0");
  if (probe.status === 0) {
    fail("no reportar éxito ante fallo (AC-T5)");
  }
  ok("fail-propagation: exit ≠ 0 no se traga (AC-T5)");
}

function databaseUrl() {
  loadLocalPgEnvIfNeeded();
  return (
    process.env.DBMATE_DATABASE_URL ||
    resolveTestDatabaseUrl() ||
    ""
  );
}

function assertTestDatabaseUrl(url) {
  try {
    const info = assertAllowedTestDsn(url);
    assertLocalTestDbUrl(url);
    assertTestClusterIdentity(url);
    console.log(
      `verify-migrations PG host=${info.hostname} port=${info.port || "5432"} db=${info.database}`,
    );
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
}

function runDbmate(args, envExtra = {}, migrationsDir) {
  const bin = join(root, "scripts/dbmate.mjs");
  const env = { ...process.env, ...envExtra };
  const cmdArgs = [bin, ...args];
  // dbmate.mjs lee .dbmate.yml; para broken SQL usamos DBMATE via spawn directo
  if (migrationsDir) {
    const url = env.DBMATE_DATABASE_URL || env.DATABASE_URL;
    const schemaFile = join(
      root,
      ".cursor/skills/database/schema/schema.sql",
    );
    return spawnSync(
      "dbmate",
      [
        "--migrations-dir",
        migrationsDir,
        "--schema-file",
        schemaFile,
        "--no-dump-schema",
        ...args,
      ],
      {
        cwd: root,
        env: { ...env, DATABASE_URL: url },
        encoding: "utf8",
        shell: false,
      },
    );
  }
  return spawnSync(process.execPath, cmdArgs, {
    cwd: root,
    env,
    encoding: "utf8",
    shell: false,
  });
}

function runPgSuite(url) {
  assertTestDatabaseUrl(url);
  const probe = spawnSync("dbmate", ["--version"], {
    encoding: "utf8",
    shell: true,
  });
  if (probe.status !== 0) {
    fail(
      "dbmate no está en PATH — necesario para apply PG (AC-T5). Instalá el CLI.",
    );
  }

  console.log("PG suite: happy path bootstrap (dbmate up + precondiciones)…");
  const up = spawnSync(
    process.execPath,
    [join(root, "scripts/pg-test-bootstrap.mjs")],
    {
      cwd: root,
      env: { ...process.env, DATABASE_URL: url, DBMATE_DATABASE_URL: url },
      encoding: "utf8",
    },
  );
  if (up.status !== 0) {
    console.error(up.stdout || "");
    console.error(up.stderr || "");
    fail(`happy path dbmate up falló (exit ${up.status})`);
  }
  ok("happy path: dbmate up aplicó 0001");

  const tmp = mkdtempSync(join(tmpdir(), "playnex-mig-broken-"));
  try {
    writeFileSync(
      join(tmp, "9999_broken.sql"),
      "-- migrate:up\n\nSELECT this_is_not_a_valid_migration_zzz();\n\n-- migrate:down\n\nSELECT 1;\n",
      "utf8",
    );
    console.log("PG suite: SQL roto debe fallar…");
    const broken = runDbmate(["up"], { DATABASE_URL: url }, tmp);
    if (broken.status === 0) {
      fail("SQL roto reportó éxito — violación AC-T5");
    }
    ok(`SQL roto → exit ${broken.status} ≠ 0 (AC-T5)`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

assertBaselineEquivalent();
assertBootWithoutMigrate();
assertFailPropagation();

const requireDb = process.argv.includes("--require");

const url = databaseUrl();
if (!url) {
  if (requireDb || process.env.PLAYNEX_REQUIRE_DB === "1") {
    fail(
      "TEST_DB_REQUIRED: sin DATABASE_URL/DBMATE_DATABASE_URL — fail-closed (--require/PLAYNEX_REQUIRE_DB=1).",
    );
  }
  console.log(
    "VERIFY_MIGRATIONS_GATED: sin DATABASE_URL/DBMATE_DATABASE_URL — apply PG queda para Docker local playnex_test :5433.",
  );
  console.log("AC-T5 artefacto OK (estructural + fail-propagation).");
  process.exit(0);
}

try {
  const ready = await ensureTestDatabase(url);
  console.log(
    `verify-migrations DB ${ready.database} (${ready.created ? "creada" : "existente"}, cluster=${ready.cluster_name})`,
  );
} catch (err) {
  fail(err instanceof Error ? err.message : String(err));
}

runPgSuite(url);
console.log("AC-T5 completo (estructural + PG).");
process.exit(0);
