#!/usr/bin/env node
/**
 * Harness PG PlayNexStore — solo `playnex_test` en Docker local.
 *
 * Target canónico:
 *   postgres:18 loopback `127.0.0.1:5433` con `-c cluster_name=playnex-local-test`
 *   Puerto configurable por `PLAYNEX_TEST_PORT` (default 5433) para aislar
 *   worktrees en paralelo; `:5433` sigue siendo el canónico del árbol principal.
 *
 * Puerto legacy `:15437` (túnel histórico) → rechazado salvo
 * `PLAYNEX_ALLOW_LEGACY_TEST_PORT=1`.
 *
 * Fuente de verdad DSN: `resolveAndAssertTestUrl()` (esta unidad).
 *
 * Excepción consciente a test-infra (Virtumall / `virtumall-test`):
 * PlayNex NO usa compose `virtumall-test`.
 */
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const PLAYNEX_TEST_ROLE = "playnex_test";
export const PLAYNEX_TEST_DB = "playnex_test";
export const PLAYNEX_TEST_HOST = "127.0.0.1";
/**
 * Puerto canónico: PG test local Docker (loopback). No invertir con LEGACY.
 * `PLAYNEX_TEST_PORT` permite aislar worktrees en paralelo (default 5433).
 */
export const PLAYNEX_TEST_PORT = (() => {
  const raw = process.env.PLAYNEX_TEST_PORT;
  if (!raw) return 5433;
  const port = Number(raw);
  return Number.isInteger(port) && port > 0 && port <= 65535 ? port : 5433;
})();
/** Puerto legacy (túnel SSH histórico / Virtumall). Rechazado sin flag. */
export const PLAYNEX_LEGACY_TEST_PORT = 15437;
/** @deprecated Usar PLAYNEX_LEGACY_TEST_PORT. */
export const PLAYNEX_TEST_TUNNEL_PORT = PLAYNEX_LEGACY_TEST_PORT;
/** Identidad del contenedor local (`postgres -c cluster_name=...`). */
export const PLAYNEX_TEST_CLUSTER_NAME = "playnex-local-test";
export const MAX_POOL_SIZE = 5;

export const TEST_DB_REFUSED = "TEST_DB_REFUSED";
export const TEST_ROLE_REFUSED = "TEST_ROLE_REFUSED";
export const TEST_DSN_FORBIDDEN = "TEST_DSN_FORBIDDEN";
export const TEST_REMOTE_REFUSED = "TEST_REMOTE_REFUSED";
export const TEST_PORT_REFUSED = "TEST_PORT_REFUSED";
export const TEST_CLUSTER_REFUSED = "TEST_CLUSTER_REFUSED";
export const TEST_HARNESS_GATED = "TEST_HARNESS_GATED";

const LOCAL_PG_ENV_PATH = join(root, "reports/mutation/local-pg.env");
const CLUSTER_PROBE = join(root, "scripts/pg-cluster-probe.mjs");
let localPgEnvLoaded = false;
/** @type {string | null} */
let verifiedClusterUrl = null;

/** Bases de app/QA — jamás target de suites. */
export const FORBIDDEN_DATABASES = Object.freeze([
  "playnexstore",
  "playnexstore_qa",
]);

export const VIRTUMALL_EXCEPTION =
  "PlayNex no usa virtumall-test; harness → playnex_test en Docker local :5433 (cluster_name=playnex-local-test).";

export class HarnessError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message);
    this.name = "HarnessError";
    this.code = code;
  }
}

/**
 * @param {string} connectionString
 * @returns {{ href: string, user: string, database: string, hostname: string, port: string }}
 */
export function parseDatabaseUrl(connectionString) {
  if (!connectionString || typeof connectionString !== "string") {
    throw new HarnessError(
      TEST_DSN_FORBIDDEN,
      `${TEST_DSN_FORBIDDEN}: DSN vacío o inválido`,
    );
  }
  let parsed;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new HarnessError(
      TEST_DSN_FORBIDDEN,
      `${TEST_DSN_FORBIDDEN}: DSN no parseable`,
    );
  }
  if (!/^postgres(ql)?:$/i.test(parsed.protocol)) {
    throw new HarnessError(
      TEST_DSN_FORBIDDEN,
      `${TEST_DSN_FORBIDDEN}: protocolo no postgres`,
    );
  }
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  const user = decodeURIComponent(parsed.username || "");
  return {
    href: connectionString,
    user,
    database,
    hostname: parsed.hostname,
    port: parsed.port || "5432",
  };
}

/**
 * ¿El DSN apunta a una base de test? (sufijo `_test`).
 * @param {string} connectionString
 */
export function isTestDatabaseUrl(connectionString) {
  try {
    const info = parseDatabaseUrl(connectionString);
    return Boolean(info.database && info.database.endsWith("_test"));
  } catch {
    return false;
  }
}

/**
 * Guards de contrato env/DSN — NO abre conexión.
 * Orden: forbid prod/qa → sufijo `_test` → rol `playnex_test`.
 *
 * @param {string} connectionString
 * @returns {{ user: string, database: string, hostname: string, port: string, href: string }}
 */
export function assertAllowedTestDsn(connectionString) {
  const info = parseDatabaseUrl(connectionString);
  const db = info.database;

  if (
    FORBIDDEN_DATABASES.includes(db) ||
    /^playnexstore(_qa)?$/i.test(db)
  ) {
    throw new HarnessError(
      TEST_DSN_FORBIDDEN,
      `${TEST_DSN_FORBIDDEN}: DSN apunta a ${db || "(vacío)"} — solo playnex_test`,
    );
  }

  if (!db || !db.endsWith("_test")) {
    throw new HarnessError(
      TEST_DB_REFUSED,
      `${TEST_DB_REFUSED}: nombre DB debe terminar en _test (recibió ${db || "(vacío)"})`,
    );
  }

  if (info.user !== PLAYNEX_TEST_ROLE) {
    throw new HarnessError(
      TEST_ROLE_REFUSED,
      `${TEST_ROLE_REFUSED}: rol debe ser ${PLAYNEX_TEST_ROLE} (recibió ${info.user || "(vacío)"})`,
    );
  }

  return info;
}

/**
 * @deprecated Túnel VPS retirado; siempre false.
 * @param {NodeJS.ProcessEnv} [_env]
 */
export function isTunnelTestAllowed(_env = process.env) {
  return false;
}

/**
 * Anti-remoto + puerto canónico. `:15437` legacy rechazado salvo flag.
 *
 * @param {string} connectionString
 * @param {NodeJS.ProcessEnv} [env]
 */
export function assertLocalTestDbUrl(connectionString, env = process.env) {
  const info = parseDatabaseUrl(connectionString);
  const host = info.hostname;
  const local =
    host === "127.0.0.1" || host === "localhost" || host === "::1";
  if (!local) {
    throw new HarnessError(
      TEST_REMOTE_REFUSED,
      `${TEST_REMOTE_REFUSED}: host ${host} no es loopback — usá PG local :${PLAYNEX_TEST_PORT}`,
    );
  }

  const portNum = Number(info.port || "5432");
  const allowLegacy =
    env.PLAYNEX_ALLOW_LEGACY_TEST_PORT === "1" ||
    env.PLAYNEX_ALLOW_LEGACY_TEST_PORT === "true";

  if (portNum === PLAYNEX_LEGACY_TEST_PORT && !allowLegacy) {
    throw new HarnessError(
      TEST_PORT_REFUSED,
      `${TEST_PORT_REFUSED}: puerto ${PLAYNEX_LEGACY_TEST_PORT} es legacy (túnel). ` +
        `Usá :${PLAYNEX_TEST_PORT} o PLAYNEX_ALLOW_LEGACY_TEST_PORT=1 (no recomendado).`,
    );
  }

  if (portNum !== PLAYNEX_TEST_PORT && !(portNum === PLAYNEX_LEGACY_TEST_PORT && allowLegacy)) {
    throw new HarnessError(
      TEST_PORT_REFUSED,
      `${TEST_PORT_REFUSED}: puerto ${portNum} no es :${PLAYNEX_TEST_PORT} ` +
        `(ni legacy :${PLAYNEX_LEGACY_TEST_PORT} con flag)`,
    );
  }

  return info;
}

/**
 * Verifica `SHOW cluster_name` = playnex-local-test (1× por URL/proceso).
 * @param {string} connectionString
 * @returns {{ skipped: boolean, cluster_name?: string }}
 */
export function assertTestClusterIdentity(connectionString) {
  assertAllowedTestDsn(connectionString);
  assertLocalTestDbUrl(connectionString);
  if (verifiedClusterUrl === connectionString) {
    return { skipped: true, cluster_name: PLAYNEX_TEST_CLUSTER_NAME };
  }

  const result = spawnSync(
    process.execPath,
    [CLUSTER_PROBE, connectionString, PLAYNEX_TEST_CLUSTER_NAME],
    {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
    },
  );
  if (result.status !== 0) {
    const detail = `${result.stderr || ""}\n${result.stdout || ""}`.trim();
    throw new HarnessError(
      TEST_CLUSTER_REFUSED,
      `${TEST_CLUSTER_REFUSED}: ${detail || `exit ${result.status}`}`,
    );
  }
  verifiedClusterUrl = connectionString;
  return { skipped: false, cluster_name: PLAYNEX_TEST_CLUSTER_NAME };
}

/** @internal tests */
export function __resetClusterIdentityCache() {
  verifiedClusterUrl = null;
}

/**
 * Fuente única: carga env → DSN → rol/DB → loopback/puerto → cluster_name.
 * Imprime host:puerto:db (sin password).
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @param {{ verifyCluster?: boolean, label?: string }} [opts]
 * @returns {{ url: string, info: ReturnType<typeof parseDatabaseUrl>, cluster_name: string }}
 */
export function resolveAndAssertTestUrl(env = process.env, opts = {}) {
  const verifyCluster = opts.verifyCluster !== false;
  const label = opts.label || "test-db";
  loadLocalPgEnvIfNeeded(env);
  const url = (env.DATABASE_URL_TEST || env.DATABASE_URL || "").trim() || null;
  if (!url) {
    throw new HarnessError(
      TEST_HARNESS_GATED,
      `${TEST_HARNESS_GATED}: falta DATABASE_URL_TEST / DATABASE_URL (playnex_test)`,
    );
  }
  const info = assertAllowedTestDsn(url);
  assertLocalTestDbUrl(url, env);
  let cluster_name = PLAYNEX_TEST_CLUSTER_NAME;
  if (verifyCluster) {
    assertTestClusterIdentity(url);
  }
  console.log(
    `[guard] ${label} host=${info.hostname} port=${info.port} db=${info.database}` +
      (verifyCluster ? ` cluster=${cluster_name}` : " cluster=(deferred)"),
  );
  return { url, info, cluster_name };
}

/**
 * Si no hay DSN en env, carga `reports/mutation/local-pg.env` (no pisa vars ya seteadas).
 * @param {NodeJS.ProcessEnv} [env]
 */
export function loadLocalPgEnvIfNeeded(env = process.env) {
  if (localPgEnvLoaded) return { loaded: false, reason: "already" };
  localPgEnvLoaded = true;
  const has =
    (env.DATABASE_URL_TEST || env.DATABASE_URL || "").trim().length > 0;
  if (has) return { loaded: false, reason: "env-present" };
  if (!existsSync(LOCAL_PG_ENV_PATH)) {
    return { loaded: false, reason: "no-file" };
  }
  for (const line of readFileSync(LOCAL_PG_ENV_PATH, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const k = line.slice(0, i);
    const v = line.slice(i + 1);
    if (!env[k]) env[k] = v;
  }
  return { loaded: true, reason: "local-pg.env" };
}

/** DSN crudo sin asserts (usar `resolveAndAssertTestUrl` en paths reales). */
export function resolveTestDatabaseUrl(env = process.env) {
  loadLocalPgEnvIfNeeded(env);
  return (
    (env.DATABASE_URL_TEST || env.DATABASE_URL || "").trim() || null
  );
}

/**
 * Config de Pool — guards primero; max fijo ≤ 5.
 * @param {string} connectionString
 */
export function buildPoolConfig(connectionString) {
  assertAllowedTestDsn(connectionString);
  return {
    connectionString,
    max: MAX_POOL_SIZE,
  };
}

/**
 * Abre Pool solo después de guards (+ cluster salvo PoolCtor de test).
 * @param {string} connectionString
 * @param {typeof import('pg').Pool} [PoolCtor]
 */
export async function openHarnessPool(connectionString, PoolCtor) {
  const config = buildPoolConfig(connectionString);
  assertLocalTestDbUrl(connectionString);
  if (!PoolCtor) {
    assertTestClusterIdentity(connectionString);
  }
  const Pool =
    PoolCtor ??
    (await import("pg")).default.Pool ??
    (await import("pg")).Pool;
  return new Pool(config);
}

/** Estado de corrida: schema 1×. */
let schemaAppliedThisRun = false;

/** @internal tests */
export function __resetSchemaOnceFlag() {
  schemaAppliedThisRun = false;
}

export function wasSchemaAppliedThisRun() {
  return schemaAppliedThisRun;
}

/**
 * Aplica migraciones reales (dbmate up) una sola vez por proceso.
 * @param {string} connectionString
 */
export function ensureSchemaOnce(connectionString) {
  assertAllowedTestDsn(connectionString);
  assertLocalTestDbUrl(connectionString);
  assertTestClusterIdentity(connectionString);
  if (schemaAppliedThisRun) return { skipped: true };

  const bin = join(root, "scripts/dbmate.mjs");
  const result = spawnSync(process.execPath, [bin, "up"], {
    cwd: root,
    env: {
      ...process.env,
      DATABASE_URL: connectionString,
      DBMATE_DATABASE_URL: connectionString,
    },
    encoding: "utf8",
  });
  if (result.status !== 0) {
    const detail = `${result.stderr || ""}\n${result.stdout || ""}`.trim();
    throw new Error(
      `ensureSchemaOnce: dbmate up falló (exit ${result.status}): ${detail}`,
    );
  }
  schemaAppliedThisRun = true;
  return { skipped: false };
}

/**
 * UNA TX + ROLLBACK por test (aislamiento). Schema queda fuera de esta TX.
 * @template T
 * @param {import('pg').Pool} pool
 * @param {(client: import('pg').PoolClient) => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withTestTransaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    try {
      const out = await fn(client);
      await client.query("ROLLBACK");
      return out;
    } catch (err) {
      try {
        await client.query("ROLLBACK");
      } catch {
        /* recovery: no dejar TX colgada */
      }
      throw err;
    }
  } finally {
    client.release();
  }
}

/**
 * ¿DSN elegible para happy path? (rol/DB/loopback/puerto; cluster al abrir).
 * @param {NodeJS.ProcessEnv} [env]
 */
export function isHappyPathAvailable(env = process.env) {
  const url = resolveTestDatabaseUrl(env);
  if (!url) return false;
  try {
    assertAllowedTestDsn(url);
    assertLocalTestDbUrl(url, env);
    return true;
  } catch {
    return false;
  }
}

/**
 * CLI: valida DSN de env y sale ≠ 0 si refuse.
 * Uso: node scripts/pg-test-harness.mjs assert-dsn
 *      node scripts/pg-test-harness.mjs assert-dsn '<url>'
 */
async function main(argv) {
  const cmd = argv[0] || "assert-dsn";
  if (cmd === "assert-dsn") {
    const urlArg = argv[1];
    try {
      if (urlArg) {
        assertAllowedTestDsn(urlArg);
        assertLocalTestDbUrl(urlArg);
        assertTestClusterIdentity(urlArg);
        const info = parseDatabaseUrl(urlArg);
        console.log(
          `OK: host=${info.hostname} port=${info.port} db=${info.database} cluster=${PLAYNEX_TEST_CLUSTER_NAME} pool≤${MAX_POOL_SIZE}`,
        );
      } else {
        const { info } = resolveAndAssertTestUrl();
        console.log(
          `OK: host=${info.hostname} port=${info.port} db=${info.database} cluster=${PLAYNEX_TEST_CLUSTER_NAME} pool≤${MAX_POOL_SIZE}`,
        );
      }
      console.log(`NOTE: ${VIRTUMALL_EXCEPTION}`);
      process.exit(0);
    } catch (err) {
      const code = err instanceof HarnessError ? err.code : "HARNESS_ERROR";
      console.error(`${code}: ${err.message}`);
      process.exit(1);
    }
  }
  console.error(`Uso: node scripts/pg-test-harness.mjs assert-dsn [url]`);
  process.exit(1);
}

const isDirect =
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirect) {
  main(process.argv.slice(2));
}
