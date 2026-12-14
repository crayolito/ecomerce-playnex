#!/usr/bin/env node
/**
 * Suite de la feature home-editable. Corre tests/home-editable/** con el
 * harness PG local :5433 y stubs de server-only/next-cache para Node.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describeSuiteDatabase, loadLocalPgEnvIfNeeded } from "./pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const suiteDir = "tests/home-editable";
const abs = join(root, suiteDir);

if (!existsSync(abs)) {
  console.error(`run-home-editable-tests: falta ${suiteDir}/`);
  process.exit(1);
}

const files = readdirSync(abs)
  .filter((f) => f.endsWith(".test.ts") || f.endsWith(".test.mjs"))
  .map((f) => relative(root, join(abs, f)).split("\\").join("/"))
  .sort();

if (files.length === 0) {
  console.error("run-home-editable-tests: no hay *.test.ts / *.test.mjs");
  process.exit(1);
}

loadLocalPgEnvIfNeeded();
{
  const db = describeSuiteDatabase("home-editable");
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
