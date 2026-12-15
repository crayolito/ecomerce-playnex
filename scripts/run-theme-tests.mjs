#!/usr/bin/env node
/**
 * Suite `tema-sitio`: corre `tests/theme/**` con el harness PG local (:5433).
 * Los tests con BD se auto-gatean sin `DATABASE_URL_TEST`; el recibo los exige
 * con el preflight fail-closed. Concurrencia 1 porque la concurrencia real ya
 * abre su propia base efímera y el estado de rate limit es por proceso.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describeSuiteDatabase, loadLocalPgEnvIfNeeded } from "./pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const suiteDir = "tests/theme";
const abs = join(root, suiteDir);

if (!existsSync(abs)) {
  console.error(`run-theme-tests: falta ${suiteDir}/`);
  process.exit(1);
}

const files = readdirSync(abs)
  .filter((f) => f.endsWith(".test.ts") || f.endsWith(".test.mjs"))
  .map((f) => relative(root, join(abs, f)).split("\\").join("/"))
  .sort();

if (files.length === 0) {
  console.error("run-theme-tests: no hay *.test.ts / *.test.mjs");
  process.exit(1);
}

loadLocalPgEnvIfNeeded();
{
  const db = describeSuiteDatabase("theme");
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
process.exit(result.status ?? 1);
