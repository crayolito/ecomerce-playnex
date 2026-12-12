#!/usr/bin/env node
/**
 * Suite Stryker de la ficha/import de proveedores (specs/admin-proveedores, AC-TEST-4).
 * Muta el validador puro (AC-VAL) y la importación transaccional (AC-CAT-3/4).
 * Los tests de import son de integración contra SQL real: sin DSN el runner
 * falla en vez de fingir verde (fail-closed, igual que stock-import).
 */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadLocalPgEnvIfNeeded, resolveTestDatabaseUrl } from "./pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

loadLocalPgEnvIfNeeded();

if (!resolveTestDatabaseUrl()) {
  console.error("✖ mutation admin-proveedores: falta DATABASE_URL_TEST (exportalo antes de Stryker)");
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
    "tests/vemper/provider-validator.test.ts",
    "tests/vemper/provider-import.test.ts",
    "tests/vemper/provider-validator-mutation.test.ts",
    "tests/vemper/provider-import-mutation.test.ts",
  ],
  { cwd: root, stdio: "inherit", env: process.env, shell: false },
);
process.exit(result.status ?? 1);
