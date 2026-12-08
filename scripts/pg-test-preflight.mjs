#!/usr/bin/env node
/**
 * Preflight de BD de test — FAIL-CLOSED.
 *
 * Orden: DSN canónico (con nombre derivado por worktree) → guards (rol/nombre/
 * loopback/puerto) → crea la base si falta → conexión con timeout → cluster_name.
 * Cualquier fallo es exit ≠ 0: nunca hay skip silencioso.
 *
 * Uso:
 *   node scripts/pg-test-preflight.mjs [--require] [--db <nombre>] [--run "<cmd>"]
 *
 *   --require   fallo duro (lo usa el recibo). Sin el flag solo diagnostica,
 *               pero igual sale ≠ 0 si la BD no responde.
 *   --db        fuerza el nombre de base (validado).
 *   --run       ejecuta el comando con PLAYNEX_REQUIRE_DB=1 y propaga su exit.
 *               Evita depender de exportar env entre procesos en Windows.
 */
import { spawnSync } from "node:child_process";
import {
  PLAYNEX_TEST_CLUSTER_NAME,
  assertAllowedTestDbName,
  assertAllowedTestDsn,
  assertLocalTestDbUrl,
  ensureTestDatabase,
  loadLocalPgEnvIfNeeded,
  resolveTestDatabaseUrl,
  withDatabaseName,
} from "./pg-test-harness.mjs";

const argv = process.argv.slice(2);

function value(name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

function fail(code, detail) {
  console.error(`✖ ${code}: ${detail}`);
  process.exit(1);
}

const runIndex = argv.indexOf("--run");
const runCmd = runIndex >= 0 ? argv[runIndex + 1] : undefined;

loadLocalPgEnvIfNeeded();
let url = resolveTestDatabaseUrl();

if (!url) {
  fail(
    "TEST_HARNESS_GATED",
    "falta DATABASE_URL_TEST / DATABASE_URL (playnex_test o playnex_<slug>_test)",
  );
}

const forcedDb = value("--db");
if (forcedDb) {
  assertAllowedTestDbName(forcedDb, "--db");
  url = withDatabaseName(url, forcedDb);
}

try {
  assertAllowedTestDsn(url);
  assertLocalTestDbUrl(url);
} catch (err) {
  fail(err?.code ?? "TEST_DSN_REFUSED", err instanceof Error ? err.message : String(err));
}

let ensured;
try {
  ensured = await ensureTestDatabase(url);
} catch (err) {
  fail(err?.code ?? "TEST_DB_UNREACHABLE", err instanceof Error ? err.message : String(err));
}

let cluster;
try {
  const pg = (await import("pg")).default ?? (await import("pg"));
  const client = new pg.Client({
    connectionString: url,
    connectionTimeoutMillis: 5000,
  });
  try {
    await client.connect();
    const r = await client.query("SELECT 1 AS ok");
    if (r.rows[0]?.ok !== 1) fail("TEST_DB_UNREACHABLE", "SELECT 1 no devolvió fila");
    const c = await client.query("SHOW cluster_name");
    cluster = c.rows[0]?.cluster_name ?? "";
  } finally {
    try {
      await client.end();
    } catch {
      /* ignore */
    }
  }
} catch (err) {
  fail("TEST_DB_UNREACHABLE", err instanceof Error ? err.message.split("\n")[0] : String(err));
}

if (cluster !== PLAYNEX_TEST_CLUSTER_NAME) {
  fail(
    "TEST_CLUSTER_REFUSED",
    `cluster_name=${cluster || "(vacío)"} esperado=${PLAYNEX_TEST_CLUSTER_NAME}`,
  );
}

const info = assertAllowedTestDsn(url);
console.log(
  `[preflight] host=${info.hostname} port=${info.port} db=${info.database} cluster=${cluster}` +
    `${ensured.created ? " created=1" : ""}`,
);

if (runCmd) {
  const r = spawnSync(runCmd, {
    shell: true,
    stdio: "inherit",
    env: { ...process.env, PLAYNEX_REQUIRE_DB: "1" },
  });
  process.exit(r.status ?? 1);
}

// Llegar acá = BD sana. `--require` no cambia el exit (1 = fallo siempre):
// documenta la intención del caller (recibo) y el diagnóstico es el mismo.
process.exit(0);
