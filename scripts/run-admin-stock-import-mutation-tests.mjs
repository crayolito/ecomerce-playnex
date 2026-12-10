#!/usr/bin/env node
/**
 * Suite Stryker para la importación de stock (tasks U3.11).
 * Los asserts son de integración contra SQL real: sin DSN el runner falla
 * en vez de fingir verde.
 */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadLocalPgEnvIfNeeded, resolveTestDatabaseUrl } from "./pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

loadLocalPgEnvIfNeeded();

// Fail-closed: en el sandbox de Stryker `reports/mutation/local-pg.env` no se
// copia, así que sin DSN exportado los tests de BD se saltarían y todo mutante
// "sobreviviría". Sin DSN no hay corrida válida.
if (!resolveTestDatabaseUrl()) {
  console.error("✖ mutation stock-import: falta DATABASE_URL_TEST (exportalo antes de Stryker)");
  process.exit(2);
}

const result = spawnSync(
  process.execPath,
  [
    "--import",
    "./scripts/stub-server-only.mjs",
    "--experimental-strip-types",
    "--test",
    "--test-concurrency=1",
    "tests/admin/stock-import.test.ts",
  ],
  { cwd: root, stdio: "inherit", env: process.env, shell: false },
);
process.exit(result.status ?? 1);
