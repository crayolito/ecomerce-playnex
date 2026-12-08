#!/usr/bin/env node
/**
 * Bases de test por worktree/sesión — mismo cluster, nombres distintos.
 *
 * Uso:
 *   node scripts/pg-test-db.mjs ensure [<nombre>|--current]
 *   node scripts/pg-test-db.mjs list
 *   node scripts/pg-test-db.mjs dump   <nombre> [--out <archivo>]
 *   node scripts/pg-test-db.mjs drop   [<nombre>|--current] --yes [--force] [--dump] [--force-dev] [--confirm <nombre>]
 *
 * Convenciones:
 * - `<nombre>` completo debe cumplir PLAYNEX_TEST_DB_RE (`playnex_test` | `playnex_<slug>_test`).
 * - Un slug corto (`cuenta`) se expande a `playnex_cuenta_test`.
 * - `ensure` es idempotente y crea dentro del MISMO cluster (verify de cluster_name).
 * - `drop` exige `--yes`; `playnex_test` (la base del DEV) exige además
 *   `--force-dev --confirm playnex_test`.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PLAYNEX_TEST_CLUSTER_NAME,
  PLAYNEX_TEST_DB,
  PLAYNEX_TEST_DB_RE,
  PLAYNEX_TEST_ROLE,
  assertAllowedTestDbName,
  assertAllowedTestDsn,
  assertLocalTestDbUrl,
  deriveWorktreeDbName,
  ensureTestDatabase,
  loadLocalPgEnvIfNeeded,
  maintenanceDatabaseUrl,
  resolveTestDatabaseUrl,
  sanitizeWorktreeSlug,
  withDatabaseName,
} from "./pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CONTAINER = process.env.PLAYNEX_TEST_CONTAINER || "playnex-pg-test";

function usage() {
  console.error(
    "uso: pg-test-db.mjs <ensure|list|dump|drop> [nombre|--current] [--yes] [--force] [--dump] [--force-dev] [--confirm <nombre>] [--out <archivo>]",
  );
  process.exit(2);
}

const argv = process.argv.slice(2);
const cmd = (argv[0] || "").toLowerCase();
const args = argv.slice(1);
const has = (f) => args.includes(f);
const valueOf = (f) => {
  const i = args.indexOf(f);
  return i >= 0 ? args[i + 1] : undefined;
};

/** Posicional (ignora flags y sus valores). */
function positional() {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--current") continue;
    if (["--out", "--confirm"].includes(a)) {
      i++;
      continue;
    }
    if (a.startsWith("--")) continue;
    out.push(a);
  }
  return out;
}

/**
 * Nombre completo desde argumento/--current/derivación.
 * @param {string | undefined} arg
 */
export function resolveDbArg(arg) {
  if (!arg || arg === "--current") return deriveWorktreeDbName();
  // Nunca expandir un destino prod/QA a una base de test (evita confusiones).
  if (/^playnexstore(_qa)?$/i.test(arg)) {
    throw new Error(`nombre inválido: ${arg} es una base de producción/QA, no de test`);
  }
  if (PLAYNEX_TEST_DB_RE.test(arg)) return assertAllowedTestDbName(arg, "nombre");
  if (/^[a-z0-9_-]+$/i.test(arg)) return `playnex_${sanitizeWorktreeSlug(arg)}_test`;
  throw new Error(`nombre inválido: ${arg} (usá playnex_<slug>_test o un slug)`);
}

/**
 * Reglas de borrado (puras, sin conectar).
 * @param {string} target
 * @param {{ yes: boolean, forceDev: boolean, confirm?: string }} opts
 */
export function assertDroppable(target, opts) {
  if (!opts.yes) throw new Error("drop requiere --yes");
  if (target === PLAYNEX_TEST_DB) {
    if (!opts.forceDev || opts.confirm !== PLAYNEX_TEST_DB) {
      throw new Error(
        `${PLAYNEX_TEST_DB} es la base del DEV: requiere --force-dev --confirm ${PLAYNEX_TEST_DB}`,
      );
    }
  }
  return target;
}

function testUrl() {
  loadLocalPgEnvIfNeeded();
  const url = resolveTestDatabaseUrl();
  if (!url) {
    console.error("✖ TEST_HARNESS_GATED: falta DATABASE_URL_TEST / DATABASE_URL");
    process.exit(1);
  }
  assertAllowedTestDsn(url);
  assertLocalTestDbUrl(url);
  return url;
}

async function withMaintenance(fn) {
  const url = testUrl();
  const pg = (await import("pg")).default ?? (await import("pg"));
  const client = new pg.Client({
    connectionString: maintenanceDatabaseUrl(url),
    connectionTimeoutMillis: 5000,
  });
  await client.connect();
  try {
    const { rows } = await client.query("SHOW cluster_name");
    if (rows[0]?.cluster_name !== PLAYNEX_TEST_CLUSTER_NAME) {
      throw new Error(
        `TEST_CLUSTER_REFUSED: cluster_name=${rows[0]?.cluster_name ?? "(vacío)"}`,
      );
    }
    return await fn(client, url);
  } finally {
    try {
      await client.end();
    } catch {
      /* ignore */
    }
  }
}

function stamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function dumpDatabase(dbName) {
  const out = valueOf("--out") || join(root, "backups", `pgtest-${dbName}-${stamp()}.dump`);
  mkdirSync(dirname(out), { recursive: true });
  const r = spawnSync(
    "docker",
    ["exec", CONTAINER, "pg_dump", "-U", PLAYNEX_TEST_ROLE, "-d", dbName, "-Fc"],
    { windowsHide: true, maxBuffer: 512 * 1024 * 1024 },
  );
  if (r.status !== 0) {
    throw new Error(
      `pg_dump falló (exit ${r.status}): ${(r.stderr || Buffer.from("")).toString().trim()}`,
    );
  }
  writeFileSync(out, r.stdout);
  console.log(`✔ dump ${dbName} → ${out}`);
  return out;
}

async function main() {
  if (!cmd) usage();

  if (cmd === "ensure") {
    const target = resolveDbArg(positional()[0]);
    const url = withDatabaseName(testUrl(), target);
    const res = await ensureTestDatabase(url);
    console.log(
      `✔ ${res.database} ${res.created ? "creada" : "ya existía"} (cluster=${res.cluster_name})`,
    );
    return;
  }

  if (cmd === "list") {
    const rows = await withMaintenance((client) =>
      client.query(
        "SELECT datname FROM pg_database WHERE datname LIKE 'playnex%' AND datistemplate = false ORDER BY 1",
      ),
    );
    for (const row of rows.rows) console.log(row.datname);
    return;
  }

  if (cmd === "dump") {
    const target = resolveDbArg(positional()[0]);
    assertAllowedTestDbName(target, "nombre");
    dumpDatabase(target);
    return;
  }

  if (cmd === "drop") {
    const target = resolveDbArg(positional()[0]);
    assertDroppable(target, {
      yes: has("--yes"),
      forceDev: has("--force-dev"),
      confirm: valueOf("--confirm"),
    });

    if (has("--dump")) dumpDatabase(target);

    await withMaintenance(async (client) => {
      const active = await client.query(
        "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
        [target],
      );
      if (active.rows[0].n > 0) {
        if (!has("--force")) {
          throw new Error(
            `${target} tiene ${active.rows[0].n} conexión(es) activas: usá --force para terminarlas`,
          );
        }
        await client.query(
          "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
          [target],
        );
        console.log(`✔ ${active.rows[0].n} conexión(es) terminadas en ${target}`);
      }
      await client.query(`DROP DATABASE IF EXISTS "${target}"`);
      console.log(`✔ ${target} eliminada`);
    });
    return;
  }

  usage();
}

const isDirect =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
  main().catch((err) => {
    console.error(`✖ ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  });
}
