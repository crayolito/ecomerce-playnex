#!/usr/bin/env node
/**
 * Suite storefront (U0-U8). Corre `tests/storefront/**` con el harness PG local :5433.
 * Los tests con BD se auto-gatean sin `playnex_test`; el recibo los exige con preflight.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describeSuiteDatabase, loadLocalPgEnvIfNeeded } from "./pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const suiteDir = "tests/storefront";
const abs = join(root, suiteDir);

if (!existsSync(abs)) {
  console.error(`run-storefront-tests: falta ${suiteDir}/`);
  process.exit(1);
}

const files = readdirSync(abs)
  .filter((f) => f.endsWith(".test.ts") || f.endsWith(".test.mjs"))
  .map((f) => relative(root, join(abs, f)).split("\\").join("/"))
  .sort();

if (files.length === 0) {
  console.error("run-storefront-tests: no hay *.test.ts / *.test.mjs");
  process.exit(1);
}

loadLocalPgEnvIfNeeded();
{
  // Un DSN inválido no debe salir como stack trace: mensaje + salida concreta.
  const db = describeSuiteDatabase("storefront");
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
