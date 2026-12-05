#!/usr/bin/env node
/**
 * Harness PG PlayNexStore — solo `playnex_test`.
 *
 * Target preferido (DEV / mutation / CI local):
 *   Docker descartable `postgres:18` en loopback `127.0.0.1:5433`
 *   (ver `reports/mutation/_setup-local-pg-tuned.mjs` + `local-pg.env`).
 *
 * Alternativa ops (VPS): túnel SSH `127.0.0.1:15437` → pg-prod Dokploy.
 * Mutation/Stryker rechaza :15437 salvo `ALLOW_TUNNEL_MUTATION=1`
 * (`scripts/mutation-infra-guard.mjs`).
 *
 * Excepción consciente a test-infra (Virtumall / `virtumall-test`):
 * PlayNex NO usa compose `virtumall-test`. verify no exige ese contenedor.
 * Fuente: `.cursor/skills/database/schema/notes.md` § Tests HTTP+BD.
 *
 * Contrato:
 * - Guards ANTES de abrir conexión (TEST_DSN_FORBIDDEN / TEST_DB_REFUSED / TEST_ROLE_REFUSED)
 * - Schema dbmate 0001 una vez por corrida
 * - Cada test: UNA TX + ROLLBACK
 * - Pool max ≤ 5
 */
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const PLAYNEX_TEST_ROLE = "playnex_test";
export const PLAYNEX_TEST_DB = "playnex_test";
export const PLAYNEX_TEST_HOST = "127.0.0.1";
/** Puerto preferido: PG test local Docker (loopback). Túnel VPS = 15437. */
export const PLAYNEX_TEST_PORT = 5433;
export const PLAYNEX_TEST_TUNNEL_PORT = 15437;
export const MAX_POOL_SIZE = 5;

export const TEST_DB_REFUSED = "TEST_DB_REFUSED";
export const TEST_ROLE_REFUSED = "TEST_ROLE_REFUSED";
export const TEST_DSN_FORBIDDEN = "TEST_DSN_FORBIDDEN";
export const TEST_HARNESS_GATED = "TEST_HARNESS_GATED";

/** Bases de app/QA — jamás target de suites. */
export const FORBIDDEN_DATABASES = Object.freeze([
  "playnexstore",
  "playnexstore_qa",
]);

export const VIRTUMALL_EXCEPTION =
  "PlayNex no usa virtumall-test; harness → playnex_test en Docker local :5433 (preferido) o túnel VPS :15437.";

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
 * Guards de contrato env/DSN — NO abre conexión (recovery: sin conn a DB mala).
 * Orden: forbid prod/qa → sufijo `_test` → rol `playnex_test`.
 *
 * @param {string} connectionString
 * @returns {{ user: string, database: string, hostname: string, port: string }}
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

/** DSN de test: DATABASE_URL_TEST gana; fallback DATABASE_URL. */
export function resolveTestDatabaseUrl(env = process.env) {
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
 * Abre Pool solo después de guards. `PoolCtor` inyectable (tests / recovery).
 * @param {string} connectionString
 * @param {typeof import('pg').Pool} [PoolCtor]
 */
export async function openHarnessPool(connectionString, PoolCtor) {
  const config = buildPoolConfig(connectionString);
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
 * Aplica migraciones reales (dbmate up / 0001) una sola vez por proceso.
 * @param {string} connectionString
 */
export function ensureSchemaOnce(connectionString) {
  assertAllowedTestDsn(connectionString);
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
 * ¿Hay DSN elegible para happy path? (aún puede fallar si PG no está arriba).
 * @param {NodeJS.ProcessEnv} [env]
 */
export function isHappyPathAvailable(env = process.env) {
  const url = resolveTestDatabaseUrl(env);
  if (!url) return false;
  try {
    assertAllowedTestDsn(url);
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
    const url = argv[1] || resolveTestDatabaseUrl();
    if (!url) {
      console.error(
        `${TEST_HARNESS_GATED}: falta DATABASE_URL_TEST / DATABASE_URL (playnex_test)`,
      );
      process.exit(2);
    }
    try {
      const info = assertAllowedTestDsn(url);
      console.log(
        `OK: DSN permitido db=${info.database} role=${info.user} pool≤${MAX_POOL_SIZE}`,
      );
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
