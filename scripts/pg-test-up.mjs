#!/usr/bin/env node
/**
 * Arranque idempotente del Postgres de test — UN solo contenedor/puerto.
 *
 * - Reutiliza `playnex-pg-test` si existe (start si está stopped).
 * - Si no existe NINGÚN `playnex-pg-test*`, lo crea con el `docker run` canónico
 *   de `docs/pg-test-local.md` (postgres:18, 127.0.0.1:5433, cluster_name).
 * - Si existe un SEGUNDO `playnex-pg-test*` (ej. `playnex-pg-test-5434`),
 *   FALLA con TEST_DB_DUPLICATE_CONTAINER: no crea, no borra, no detiene nada.
 *
 * Uso: node scripts/pg-test-up.mjs
 */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PLAYNEX_TEST_CLUSTER_NAME,
  PLAYNEX_TEST_DB,
  PLAYNEX_TEST_HOST,
  PLAYNEX_TEST_PORT,
  PLAYNEX_TEST_ROLE,
  TEST_DB_DUPLICATE_CONTAINER,
  TEST_DB_PASSWORD_MISSING,
  loadLocalPgEnvIfNeeded,
  parseDatabaseUrl,
  resolveTestDatabaseUrl,
} from "./pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const CANONICAL_CONTAINER = "playnex-pg-test";
const IMAGE = "postgres:18";

/**
 * Separa el contenedor canónico de cualquier otro `playnex-pg-test*`.
 * Entrada: [{ name, status }]. Puro: no toca Docker.
 * @param {{ name: string, status: string }[]} containers
 */
export function classifyContainers(containers) {
  const matching = containers.filter((c) => /^playnex-pg-test/.test(c.name));
  const canonical = matching.filter((c) => c.name === CANONICAL_CONTAINER);
  const foreign = matching.filter((c) => c.name !== CANONICAL_CONTAINER);
  return { canonical, foreign };
}

/**
 * Argumentos del `docker run` canónico (docs/pg-test-local.md).
 * @param {string} password
 */
export function buildDockerRunArgs(password) {
  return [
    "run",
    "-d",
    "--name",
    CANONICAL_CONTAINER,
    // shm por defecto de Docker (64 MB) se llena con segmentos huérfanos de Postgres
    // ("could not resize shared memory segment"), haciendo fallar suites de BD.
    "--shm-size=1g",
    "-e",
    `POSTGRES_USER=${PLAYNEX_TEST_ROLE}`,
    "-e",
    `POSTGRES_PASSWORD=${password}`,
    "-e",
    `POSTGRES_DB=${PLAYNEX_TEST_DB}`,
    "-p",
    `${PLAYNEX_TEST_HOST}:${PLAYNEX_TEST_PORT}:5432`,
    IMAGE,
    "-c",
    `cluster_name=${PLAYNEX_TEST_CLUSTER_NAME}`,
  ];
}

function docker(args, opts = {}) {
  return spawnSync("docker", args, {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
    ...opts,
  });
}

function listContainers() {
  const r = docker([
    "ps",
    "-a",
    "--filter",
    "name=playnex-pg-test",
    "--format",
    "{{.Names}}\t{{.Status}}",
  ]);
  if (r.status !== 0) {
    console.error(`✖ docker ps falló: ${(r.stderr || r.stdout || "").trim()}`);
    process.exit(1);
  }
  return r.stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [name, status = ""] = line.split("\t");
      return { name, status };
    });
}

function resolvePassword() {
  const env = process.env.PLAYNEX_TEST_PASSWORD;
  if (env && env.trim()) return env.trim();
  loadLocalPgEnvIfNeeded();
  const url = resolveTestDatabaseUrl();
  if (!url) return null;
  try {
    const { password } = parseDatabaseUrl(url);
    return password || null;
  } catch {
    return null;
  }
}

/** Espera bloqueante sin shell (Atomics.wait). */
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function waitReady() {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const r = docker([
      "exec",
      CANONICAL_CONTAINER,
      "pg_isready",
      "-U",
      PLAYNEX_TEST_ROLE,
      "-d",
      PLAYNEX_TEST_DB,
    ]);
    if (r.status === 0) return true;
    sleepSync(1000);
  }
  return false;
}

function assertClusterName() {
  const r = docker([
    "exec",
    CANONICAL_CONTAINER,
    "psql",
    "-U",
    PLAYNEX_TEST_ROLE,
    "-d",
    PLAYNEX_TEST_DB,
    "-tAc",
    "SHOW cluster_name",
  ]);
  const got = (r.stdout || "").trim();
  if (r.status !== 0 || got !== PLAYNEX_TEST_CLUSTER_NAME) {
    throw new Error(
      `cluster_name=${got || "(vacío)"} esperado=${PLAYNEX_TEST_CLUSTER_NAME}` +
        (r.status !== 0 ? ` — ${(r.stderr || "").trim()}` : ""),
    );
  }
  return got;
}

function main() {
  const { canonical, foreign } = classifyContainers(listContainers());

  if (foreign.length > 0) {
    console.error(
      `✖ ${TEST_DB_DUPLICATE_CONTAINER}: hay ${foreign.length} contenedor(es) no canónico(s): ` +
        `${foreign.map((c) => `${c.name} (${c.status})`).join(", ")}`,
    );
    console.error(
      `   Un solo Postgres de test: ${CANONICAL_CONTAINER} en ${PLAYNEX_TEST_HOST}:${PLAYNEX_TEST_PORT}.`,
    );
    console.error(
      "   Hacé un dump y retirá el duplicado a mano (el script NO borra contenedores).",
    );
    process.exit(1);
  }

  if (canonical.length > 1) {
    console.error(
      `✖ ${TEST_DB_DUPLICATE_CONTAINER}: ${canonical.length} contenedores con el nombre canónico — revisá a mano.`,
    );
    process.exit(1);
  }

  if (canonical.length === 0) {
    const password = resolvePassword();
    if (!password) {
      console.error(
        `✖ ${TEST_DB_PASSWORD_MISSING}: definí PLAYNEX_TEST_PASSWORD o un DATABASE_URL_TEST con password.`,
      );
      process.exit(1);
    }
    const run = docker(buildDockerRunArgs(password));
    if (run.status !== 0) {
      console.error(`✖ docker run falló: ${(run.stderr || run.stdout || "").trim()}`);
      process.exit(1);
    }
    console.log(`✔ creado ${CANONICAL_CONTAINER} (${IMAGE}) en ${PLAYNEX_TEST_HOST}:${PLAYNEX_TEST_PORT}`);
  } else {
    const [container] = canonical;
    if (!/^up\b/i.test(container.status)) {
      const start = docker(["start", CANONICAL_CONTAINER]);
      if (start.status !== 0) {
        console.error(`✖ docker start falló: ${(start.stderr || start.stdout || "").trim()}`);
        process.exit(1);
      }
      console.log(`✔ ${CANONICAL_CONTAINER} arrancado (estaba ${container.status})`);
    } else {
      console.log(`✔ ${CANONICAL_CONTAINER} ya corriendo — reutilizado`);
    }
  }

  if (!waitReady()) {
    console.error(`✖ ${CANONICAL_CONTAINER} no respondió pg_isready en 30 s`);
    process.exit(1);
  }

  try {
    console.log(`✔ cluster_name=${assertClusterName()}`);
  } catch (err) {
    console.error(`✖ TEST_CLUSTER_REFUSED: ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  }

  console.log(`OK host=${PLAYNEX_TEST_HOST} port=${PLAYNEX_TEST_PORT} container=${CANONICAL_CONTAINER}`);
}

const isDirect =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) main();
