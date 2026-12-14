#!/usr/bin/env node
/**
 * Suite `paginas-html` (U-22). Corre `tests/paginas/**` con el harness PG local :5433.
 * Los tests con BD se auto-gatean sin `playnex_test`; el recibo los exige con preflight.
 * Concurrencia 1: el benchmark de rendimiento del sanitizador es sensible al ruido de CPU.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describeSuiteDatabase, loadLocalPgEnvIfNeeded } from "./pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const suiteDir = "tests/paginas";
const abs = join(root, suiteDir);

if (!existsSync(abs)) {
  console.error(`run-paginas-tests: falta ${suiteDir}/`);
  process.exit(1);
}

const files = readdirSync(abs)
  .filter((f) => f.endsWith(".test.ts") || f.endsWith(".test.mjs"))
  .map((f) => relative(root, join(abs, f)).split("\\").join("/"))
  .sort();

if (files.length === 0) {
  console.error("run-paginas-tests: no hay *.test.ts / *.test.mjs");
  process.exit(1);
}

loadLocalPgEnvIfNeeded();
{
  // Un DSN inválido no debe salir como stack trace: mensaje + salida concreta.
  const db = describeSuiteDatabase("paginas");
  if (!db.ok) {
    console.error(db.message);
    process.exit(db.exitCode);
  }
  console.log(db.message);
}

const result = spawnSync(
  process.execPath,
  [
    "--import",
    "./scripts/stub-server-only.mjs",
    "--experimental-strip-types",
    "--test",
    "--test-concurrency=1",
    ...files,
  ],
  { cwd: root, stdio: "inherit", env: process.env, shell: false },
);
// Teardown: cada test cierra su pool en `after`; el proceso hijo termina con la suite.
process.exit(result.status ?? 1);
