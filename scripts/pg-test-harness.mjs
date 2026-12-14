#!/usr/bin/env node
/**
 * Harness PG PlayNexStore — solo `playnex_test` en Docker local.
 *
 * Target canónico:
 *   postgres:18 loopback `127.0.0.1:5433` con `-c cluster_name=playnex-local-test`
 *
 * Puerto legacy `:15437` (túnel histórico) → rechazado salvo
 * `PLAYNEX_ALLOW_LEGACY_TEST_PORT=1`.
 *
 * Fuente de verdad DSN: `resolveAndAssertTestUrl()` (esta unidad).
 *
 * Excepción consciente a test-infra (Virtumall / `virtumall-test`):
 * PlayNex NO usa compose `virtumall-test`.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const PLAYNEX_TEST_ROLE = "playnex_test";
export const PLAYNEX_TEST_DB = "playnex_test";
/**
 * Regla `topology.md:19` (runner de tests: base `*_test`).
 * Acepta `playnex_test` (DEV/worktree principal) y `playnex_<slug>_test`
 * (aislamiento por worktree/sesión). La forma literal `playnex_test_<slug>`
 * NO cumple la regla; requeriría editar la política.
 */
export const PLAYNEX_TEST_DB_RE = /^playnex_(?:[a-z0-9]+_)*test$/;
export const PLAYNEX_TEST_HOST = "127.0.0.1";
/** Puerto canónico: PG test local Docker (loopback). No invertir con LEGACY. */
export const PLAYNEX_TEST_PORT = 5433;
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
export const TEST_DB_UNREACHABLE = "TEST_DB_UNREACHABLE";
export const TEST_DB_DUPLICATE_CONTAINER = "TEST_DB_DUPLICATE_CONTAINER";
export const TEST_DB_PASSWORD_MISSING = "TEST_DB_PASSWORD_MISSING";
export const EPHEMERAL_DB_DROP_REFUSED = "EPHEMERAL_DB_DROP_REFUSED";
export const EPHEMERAL_DB_SUFFIX_RE = /^u[a-z0-9]{8,16}$/;
export const EPHEMERAL_DB_LABEL_RE = /^[a-z0-9][a-z0-9_]{0,23}$/;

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
    password: decodeURIComponent(parsed.password || ""),
    database,
    hostname: parsed.hostname,
    port: parsed.port || "5432",
  };
}

/**
 * Cambia SOLO el nombre de base del DSN (conserva credenciales/host/puerto/query).
 * @param {string} connectionString
 * @param {string} database nombre ya validado
 */
export function withDatabaseName(connectionString, database) {
  const url = new URL(connectionString);
  url.pathname = `/${database}`;
  return url.toString();
}

/**
 * Slug apto como nombre de base: minúsculas, `_` como separador, sin prefijo
 * `playnex_` (playnex-cuenta → cuenta), máx. 40 chars.
 * @param {string} raw
 */
export function sanitizeWorktreeSlug(raw) {
  const slug = String(raw ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^playnex_/, "")
    .slice(0, 40)
    .replace(/^_+|_+$/g, "");
  return slug || "default";
}

/**
 * @param {string} database
 * @param {string} [label]
 */
export function assertAllowedTestDbName(database, label = "db") {
  if (!database || !PLAYNEX_TEST_DB_RE.test(database)) {
    throw new HarnessError(
      TEST_DB_REFUSED,
      `${TEST_DB_REFUSED}: ${label} debe ser playnex_test o playnex_<slug>_test (recibió ${database || "(vacío)"})`,
    );
  }
  return database;
}

/** @param {string} a @param {string} b */
function samePath(a, b) {
  const norm = (p) => {
    const abs = resolve(p).replace(/[\\/]+$/, "");
    return process.platform === "win32" ? abs.toLowerCase() : abs;
  };
  return norm(a) === norm(b);
}

/** @returns {string | null} */
function gitTopLevel() {
  const r = spawnSync("git", ["rev-parse", "--show-toplevel"], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  return r.status === 0 ? r.stdout.trim() : null;
}

/** Primera entrada de `git worktree list` = worktree principal. */
function mainWorktreePath() {
  const r = spawnSync("git", ["worktree", "list", "--porcelain"], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  if (r.status !== 0) return null;
  const line = r.stdout.split(/\r?\n/).find((l) => l.startsWith("worktree "));
  return line ? line.slice("worktree ".length).trim() : null;
}

/**
 * Base de test de ESTE worktree/sesión.
 * Orden: `PLAYNEX_TEST_DB` explícito → worktree principal = playnex_test →
 * playnex_<slug>_test. `root`/`mainWorktree` inyectables para tests.
 * @param {{ env?: NodeJS.ProcessEnv, root?: string | null, mainWorktree?: string | null }} [opts]
 */
export function deriveWorktreeDbName(opts = {}) {
  const env = opts.env ?? process.env;
  const explicit = (env.PLAYNEX_TEST_DB || "").trim();
  if (explicit) return assertAllowedTestDbName(explicit, "PLAYNEX_TEST_DB");

  const here = opts.root ?? gitTopLevel();
  const main = opts.mainWorktree ?? mainWorktreePath();
  if (!here || !main) return PLAYNEX_TEST_DB; // sin git: comportamiento histórico
  if (samePath(here, main)) return PLAYNEX_TEST_DB;
  return `playnex_${sanitizeWorktreeSlug(basename(here))}_test`;
}

/**
 * ¿El DSN apunta a una base de test de PlayNex? (`playnex_test` | `playnex_<slug>_test`).
 * @param {string} connectionString
 */
export function isTestDatabaseUrl(connectionString) {
  try {
    const info = parseDatabaseUrl(connectionString);
    return PLAYNEX_TEST_DB_RE.test(info.database);
  } catch {
    return false;
  }
}

/**
 * Guards de contrato env/DSN — NO abre conexión.
 * Orden: forbid prod/qa → rol `playnex_test` → nombre `playnex_test|playnex_<slug>_test`.
 * El rol va antes del nombre para que un DSN con rol ajeno conserve TEST_ROLE_REFUSED.
 *
 * @param {string} connectionString
 * @returns {{ user: string, password: string, database: string, hostname: string, port: string, href: string }}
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

  if (info.user !== PLAYNEX_TEST_ROLE) {
    throw new HarnessError(
      TEST_ROLE_REFUSED,
      `${TEST_ROLE_REFUSED}: rol debe ser ${PLAYNEX_TEST_ROLE} (recibió ${info.user || "(vacío)"})`,
    );
  }

  if (!PLAYNEX_TEST_DB_RE.test(db)) {
    throw new HarnessError(
      TEST_DB_REFUSED,
      `${TEST_DB_REFUSED}: nombre DB debe ser playnex_test o playnex_<slug>_test (recibió ${db || "(vacío)"})`,
    );
  }

  return info;
}

/**
 * @deprecated Túnel VPS retirado; siempre false. La firma se conserva para no
 * tocar a los llamadores; el `env` no se lee a propósito.
 */
export function isTunnelTestAllowed(env = process.env) {
  void env;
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
  const url = resolveTestDatabaseUrl(env) || null;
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

/**
 * DSN sin asserts (usar `resolveAndAssertTestUrl` en paths reales), con el
 * nombre de base derivado para este worktree/sesión.
 *
 * Deriva SOLO cuando el DSN trae `playnex_test` (la base del DEV) o cuando hay
 * `PLAYNEX_TEST_DB` explícito. Cualquier otro nombre se deja intacto para que
 * los guards sigan rechazándolo con su código específico.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string | null}
 */
export function resolveTestDatabaseUrl(env = process.env) {
  loadLocalPgEnvIfNeeded(env);
  const raw = (env.DATABASE_URL_TEST || env.DATABASE_URL || "").trim();
  if (!raw) return null;
  let info;
  try {
    info = parseDatabaseUrl(raw);
  } catch {
    return raw; // DSN roto: que los guards expliquen qué falla
  }
  const explicit = (env.PLAYNEX_TEST_DB || "").trim();
  if (explicit) {
    return withDatabaseName(raw, assertAllowedTestDbName(explicit, "PLAYNEX_TEST_DB"));
  }
  if (info.database !== PLAYNEX_TEST_DB) return raw;
  const derived = deriveWorktreeDbName({ env });
  return derived === info.database ? raw : withDatabaseName(raw, derived);
}

/**
 * Diagnóstico de BD para los runners de suite (`scripts/run-*-tests.mjs`).
 * NO lanza: devuelve un reporte con mensaje accionable — sin stack trace, que es
 * lo que el dev lee cuando el gate lo frena.
 *
 * Semántica (igual que antes de este helper):
 * - sin DSN → `ok:true` con aviso "gated" (el fail-closed lo da el preflight del recibo);
 *   con `PLAYNEX_REQUIRE_DB=1` → `ok:false` exit 1.
 * - DSN inválido o no loopback → `ok:false` exit 1 con el código del guard y la salida.
 *
 * @param {string} suite nombre corto (`checkout`, `pagos`, …)
 * @param {{ env?: NodeJS.ProcessEnv }} [opts]
 * @returns {{ ok: boolean, exitCode: number, message: string, info: ReturnType<typeof parseDatabaseUrl> | null }}
 */
export function describeSuiteDatabase(suite, opts = {}) {
  const env = opts.env ?? process.env;
  const label = `[test:${suite}]`;
  const required = env.PLAYNEX_REQUIRE_DB === "1";
  loadLocalPgEnvIfNeeded(env);
  const url = resolveTestDatabaseUrl(env);

  if (!url) {
    if (required) {
      return {
        ok: false,
        exitCode: 1,
        info: null,
        message:
          `${label} PLAYNEX_REQUIRE_DB=1 y falta DATABASE_URL_TEST.\n` +
          "   Corré: npm run pg:up   y poné DATABASE_URL_TEST en .env.local (:5433, rol playnex_test)",
      };
    }
    return {
      ok: true,
      exitCode: 0,
      info: null,
      message: `${label} sin DATABASE_URL_TEST — los casos PG quedan gated (fail-closed en el recibo via preflight)`,
    };
  }

  try {
    const info = assertAllowedTestDsn(url);
    assertLocalTestDbUrl(url, env);
    return {
      ok: true,
      exitCode: 0,
      info,
      message: `${label} BD host=${info.hostname} port=${info.port || "5432"} db=${info.database}`,
    };
  } catch (err) {
    const code = err && typeof err === "object" && err.code ? err.code : "TEST_DSN_REFUSED";
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      exitCode: 1,
      info: null,
      message:
        `${label} ${code}\n` +
        `   ${detail.replace(/\n/g, "\n   ")}\n` +
        "   Corré: npm run pg:up   y revisá DATABASE_URL_TEST en .env.local",
    };
  }
}

/**
 * Crea el DSN de la base de mantenimiento (`postgres`) del mismo cluster.
 * Uso interno de `ensureTestDatabase`.
 * @param {string} connectionString
 */
export function maintenanceDatabaseUrl(connectionString) {
  return withDatabaseName(connectionString, "postgres");
}

/**
 * Crea la base de test si falta (idempotente) dentro del MISMO cluster.
 * Verifica `cluster_name` sobre la conexión de mantenimiento ANTES de escribir.
 *
 * @param {string} connectionString
 * @param {{ env?: NodeJS.ProcessEnv, timeoutMs?: number }} [opts]
 * @returns {Promise<{ created: boolean, database: string, cluster_name: string }>}
 */
export async function ensureTestDatabase(connectionString, opts = {}) {
  const info = assertAllowedTestDsn(connectionString);
  assertLocalTestDbUrl(connectionString, opts.env ?? process.env);
  const target = info.database;

  const pg = (await import("pg")).default ?? (await import("pg"));
  const client = new pg.Client({
    connectionString: maintenanceDatabaseUrl(connectionString),
    connectionTimeoutMillis: opts.timeoutMs ?? 5000,
  });

  try {
    await client.connect();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new HarnessError(
      TEST_DB_UNREACHABLE,
      `${TEST_DB_UNREACHABLE}: no se pudo conectar para crear ${target} (${msg.split("\n")[0]})`,
    );
  }

  try {
    const cluster = await client.query("SHOW cluster_name");
    const got = cluster.rows[0]?.cluster_name ?? "";
    if (got !== PLAYNEX_TEST_CLUSTER_NAME) {
      throw new HarnessError(
        TEST_CLUSTER_REFUSED,
        `${TEST_CLUSTER_REFUSED}: cluster_name=${got} esperado=${PLAYNEX_TEST_CLUSTER_NAME}`,
      );
    }

    const exists = await client.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [target],
    );
    if (exists.rowCount === 1) {
      return { created: false, database: target, cluster_name: got };
    }

    try {
      // target ya validado por PLAYNEX_TEST_DB_RE → identificador sin comillas raras.
      await client.query(
        `CREATE DATABASE "${target}" OWNER "${PLAYNEX_TEST_ROLE}"`,
      );
      return { created: true, database: target, cluster_name: got };
    } catch (err) {
      const code = err && typeof err === "object" ? err.code : undefined;
      if (code === "42P04") {
        return { created: false, database: target, cluster_name: got }; // carrera
      }
      throw err;
    }
  } finally {
    try {
      await client.end();
    } catch {
      /* ignore */
    }
  }
}

/**
 * Nombre de base efímera derivado de la base de `baseUrl` + label + sufijo único.
 * @param {string} baseUrl
 * @param {string} label
 * @param {{ suffix?: string, env?: NodeJS.ProcessEnv }} [opts]
 * @returns {string}
 */
export function deriveEphemeralTestDatabaseName(baseUrl, label, opts = {}) {
  const info = assertAllowedTestDsn(baseUrl);
  assertLocalTestDbUrl(baseUrl, opts.env ?? process.env);
  if (typeof label !== "string" || !EPHEMERAL_DB_LABEL_RE.test(label)) {
    throw new TypeError(
      `label efímero inválido: ${String(label)} (esperado ${EPHEMERAL_DB_LABEL_RE})`,
    );
  }
  const suffix = opts.suffix ?? `u${randomBytes(6).toString("hex")}`;
  if (typeof suffix !== "string" || !EPHEMERAL_DB_SUFFIX_RE.test(suffix)) {
    throw new TypeError(
      `sufijo efímero inválido: ${String(suffix)} (esperado ${EPHEMERAL_DB_SUFFIX_RE})`,
    );
  }
  const stem = info.database.replace(/_test$/, "");
  const tail = `_${label}_${suffix}_test`;
  let stemPart = stem;
  if (Buffer.byteLength(`${stem}${tail}`, "utf8") > 63) {
    const maxStem = 63 - Buffer.byteLength(tail, "utf8");
    stemPart = stem.slice(0, Math.max(0, maxStem)).replace(/_+$/, "");
    if (!stemPart) {
      throw new RangeError(
        `no cabe nombre efímero para label=${label} suffix=${suffix} (≤63 bytes)`,
      );
    }
  }
  const name = `${stemPart}${tail}`;
  if (!PLAYNEX_TEST_DB_RE.test(name) || Buffer.byteLength(name, "utf8") > 63) {
    throw new HarnessError(
      TEST_DB_REFUSED,
      `${TEST_DB_REFUSED}: nombre efímero inválido ${name}`,
    );
  }
  return name;
}

/**
 * true solo si el nombre cumple PLAYNEX_TEST_DB_RE y tiene segmento sufijo u<8..16>.
 * @param {string} name
 */
export function isEphemeralTestDbName(name) {
  if (typeof name !== "string" || !PLAYNEX_TEST_DB_RE.test(name)) return false;
  const parts = name.split("_");
  if (parts.length < 4 || parts[0] !== "playnex" || parts[parts.length - 1] !== "test") {
    return false;
  }
  return EPHEMERAL_DB_SUFFIX_RE.test(parts[parts.length - 2] ?? "");
}

/**
 * URL efímera conservando credenciales/host/puerto/query.
 * @param {string} baseUrl
 * @param {string} label
 * @param {{ suffix?: string, env?: NodeJS.ProcessEnv }} [opts]
 */
export function ephemeralTestDatabaseUrl(baseUrl, label, opts = {}) {
  return withDatabaseName(
    baseUrl,
    deriveEphemeralTestDatabaseName(baseUrl, label, opts),
  );
}

/**
 * Crea una base efímera (y opcionalmente bootstrap vía pg-test-bootstrap.mjs).
 * @param {string} label
 * @param {{ env?: NodeJS.ProcessEnv, baseUrl?: string, suffix?: string, bootstrap?: boolean, timeoutMs?: number }} [opts]
 * @returns {Promise<{ name: string, url: string, created: boolean, bootstrapped: boolean }>}
 */
export async function createEphemeralTestDatabase(label, opts = {}) {
  const env = opts.env ?? process.env;
  const baseUrl = opts.baseUrl ?? resolveTestDatabaseUrl(env);
  if (!baseUrl) {
    throw new HarnessError(
      TEST_HARNESS_GATED,
      `${TEST_HARNESS_GATED}: falta DATABASE_URL_TEST / DATABASE_URL para base efímera`,
    );
  }
  const name = deriveEphemeralTestDatabaseName(baseUrl, label, {
    suffix: opts.suffix,
    env,
  });
  const url = withDatabaseName(baseUrl, name);
  const ensured = await ensureTestDatabase(url, {
    env,
    timeoutMs: opts.timeoutMs,
  });
  let bootstrapped = false;
  try {
    if (opts.bootstrap !== false) {
      const boot = spawnSync(
        process.execPath,
        [join(root, "scripts/pg-test-bootstrap.mjs")],
        {
          cwd: root,
          env: {
            ...env,
            DATABASE_URL: url,
            DBMATE_DATABASE_URL: url,
          },
          encoding: "utf8",
        },
      );
      if (boot.status !== 0) {
        const detail = `${boot.stderr || ""}\n${boot.stdout || ""}`.trim();
        throw new Error(
          `bootstrap efímero ${name} falló (exit ${boot.status}): ${detail}`,
        );
      }
      bootstrapped = true;
    }
  } catch (err) {
    try {
      await dropEphemeralTestDatabase(url, { env, timeoutMs: opts.timeoutMs });
    } catch {
      /* recovery: no tapar el error de bootstrap */
    }
    throw err;
  }
  return { name, url, created: ensured.created, bootstrapped };
}

/**
 * Drop seguro de base efímera: solo nombres con marca generada, nunca la base base.
 * Verifica cluster_name en la conexión de mantenimiento, termina backends y dropea.
 * @param {string} urlOrName
 * @param {{ env?: NodeJS.ProcessEnv, timeoutMs?: number }} [opts]
 */
export async function dropEphemeralTestDatabase(urlOrName, opts = {}) {
  const env = opts.env ?? process.env;
  const refuse = (msg) =>
    new HarnessError(EPHEMERAL_DB_DROP_REFUSED, `${EPHEMERAL_DB_DROP_REFUSED}: ${msg}`);
  if (typeof urlOrName !== "string" || !urlOrName.trim()) {
    throw refuse("nombre/URL vacío");
  }
  const baseUrl = resolveTestDatabaseUrl(env);
  let url;
  let name;
  if (urlOrName.includes("://")) {
    try {
      url = urlOrName;
      name = parseDatabaseUrl(urlOrName).database;
    } catch {
      throw refuse(`URL no parseable: ${urlOrName}`);
    }
  } else {
    name = urlOrName;
    if (name.startsWith("playnexstore")) {
      throw refuse(`base prod/QA prohibida: ${name}`);
    }
    if (!baseUrl) {
      throw refuse("falta DATABASE_URL_TEST para construir la URL de drop");
    }
    url = withDatabaseName(baseUrl, name);
  }
  if (!isEphemeralTestDbName(name)) {
    throw refuse(`el nombre ${name} no tiene marca efímera u<8..16>`);
  }
  if (baseUrl) {
    const baseName = parseDatabaseUrl(baseUrl).database;
    if (name === baseName) {
      throw refuse(`el nombre ${name} es la base base de DATABASE_URL_TEST`);
    }
  }
  try {
    assertAllowedTestDsn(url);
    assertLocalTestDbUrl(url, env);
  } catch (err) {
    throw refuse(err instanceof Error ? err.message : String(err));
  }

  const pg = (await import("pg")).default ?? (await import("pg"));
  const client = new pg.Client({
    connectionString: maintenanceDatabaseUrl(url),
    connectionTimeoutMillis: opts.timeoutMs ?? 5000,
  });
  try {
    await client.connect();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new HarnessError(
      TEST_DB_UNREACHABLE,
      `${TEST_DB_UNREACHABLE}: no se pudo conectar para dropear ${name} (${msg.split("\n")[0]})`,
    );
  }
  try {
    const cluster = await client.query("SHOW cluster_name");
    const got = cluster.rows[0]?.cluster_name ?? "";
    if (got !== PLAYNEX_TEST_CLUSTER_NAME) {
      throw new HarnessError(
        TEST_CLUSTER_REFUSED,
        `${TEST_CLUSTER_REFUSED}: cluster_name=${got} esperado=${PLAYNEX_TEST_CLUSTER_NAME}`,
      );
    }
    await client.query(
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
      [name],
    );
    // name validado por PLAYNEX_TEST_DB_RE → identificador seguro.
    await client.query(`DROP DATABASE IF EXISTS "${name}"`);
    return { dropped: true, name };
  } finally {
    try {
      await client.end();
    } catch {
      /* ignore */
    }
  }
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
    // La base del worktree puede no existir todavía: se crea en el mismo cluster
    // (con verify de cluster_name) antes de abrir el pool.
    await ensureTestDatabase(connectionString);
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

  // Bootstrap = ensure base + dbmate up (sin dumpear el schema del kit) + la
  // precondición de tasa USD→BOB que exige 0004. Idempotente.
  const bin = join(root, "scripts/pg-test-bootstrap.mjs");
  const result = spawnSync(process.execPath, [bin], {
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
      `ensureSchemaOnce: bootstrap falló (exit ${result.status}): ${detail}`,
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
