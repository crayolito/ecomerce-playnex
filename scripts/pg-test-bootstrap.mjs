#!/usr/bin/env node
/**
 * Bootstrap de una base de test (nueva o existente) — idempotente y fail-closed.
 *
 * 1. Guards de DSN (rol/nombre/loopback/puerto) + crea la base si falta.
 * 2. `dbmate up` con `--no-dump-schema` (NUNCA reescribe el schema canónico del kit).
 * 3. Si `0004_checkout` se niega porque falta la tasa USD→BOB (guarda explícita del
 *    propio SQL: "cargar antes de migrate"), inserta la tasa de los fixtures y
 *    reintenta UNA vez. No es un retry ciego: es la precondición que pide la migración.
 *
 * Uso: DATABASE_URL=… node scripts/pg-test-bootstrap.mjs
 */
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ensureDbmateOnPath } from "./dbmate.mjs";
import {
  assertAllowedTestDsn,
  assertLocalTestDbUrl,
  ensureTestDatabase,
} from "./pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MIGRATIONS_DIR = join(root, "db", "migrations");
const SCHEMA_FILE = join(root, ".cursor", "skills", "database", "schema", "schema.sql");

/**
 * Misma tasa que usan los fixtures de `tests/checkout/*` (6.96 BOB por USD).
 * Deuda: el literal está duplicado en varios tests; unificar en /data o
 * test/fixtures en una unidad aparte.
 */
export const BOOTSTRAP_FX_RATE = "6.960000";

/** Guard del migration 0004 (mensaje del propio SQL). */
export const FX_RATE_GUARD_RE = /falta tasa USD→BOB/i;

function fail(msg) {
  console.error(`✖ ${msg}`);
  process.exit(1);
}

function runDbmateUp(url) {
  const bin = ensureDbmateOnPath();
  const r = spawnSync(
    bin,
    [
      "--migrations-dir",
      MIGRATIONS_DIR,
      "--schema-file",
      SCHEMA_FILE,
      "--no-dump-schema",
      "up",
    ],
    {
      cwd: root,
      env: { ...process.env, DATABASE_URL: url },
      encoding: "utf8",
      shell: false,
    },
  );
  const out = `${r.stdout || ""}\n${r.stderr || ""}`.trim();
  return { status: r.status, out };
}

async function seedFxRate(url) {
  const pg = (await import("pg")).default ?? (await import("pg"));
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    await client.query(
      `INSERT INTO exchange_rates (base_currency, quote_currency, rate, note)
       SELECT 'USD', 'BOB', $1::numeric, 'pg-test-bootstrap'
       WHERE NOT EXISTS (
         SELECT 1 FROM exchange_rates
         WHERE base_currency = 'USD' AND quote_currency = 'BOB'
       )`,
      [BOOTSTRAP_FX_RATE],
    );
  } finally {
    try {
      await client.end();
    } catch {
      /* ignore */
    }
  }
}

const url = (process.env.DATABASE_URL || process.env.DBMATE_DATABASE_URL || "").trim();
if (!url) fail("TEST_HARNESS_GATED: falta DATABASE_URL/DBMATE_DATABASE_URL");

try {
  assertAllowedTestDsn(url);
  assertLocalTestDbUrl(url);
} catch (err) {
  fail(err instanceof Error ? err.message : String(err));
}

try {
  const ensured = await ensureTestDatabase(url);
  console.log(`[bootstrap] base ${ensured.database} (${ensured.created ? "creada" : "existente"})`);
} catch (err) {
  fail(err instanceof Error ? err.message : String(err));
}

let result;
try {
  result = runDbmateUp(url);
  if (result.status !== 0 && FX_RATE_GUARD_RE.test(result.out)) {
    console.log("[bootstrap] falta tasa USD→BOB (guarda de 0004): inserto fixture y reintento");
    await seedFxRate(url);
    result = runDbmateUp(url);
  }
} catch (err) {
  fail(err instanceof Error ? err.message : String(err));
}

if (result.status !== 0) fail(`dbmate up falló (exit ${result.status}):\n${result.out}`);
console.log("[bootstrap] schema al día");
