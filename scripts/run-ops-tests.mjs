#!/usr/bin/env node
/**
 * Suite Ops (scheduler único de ticks). Corre tests/ops/**.
 * Los tests con BD se auto-gatean sin `playnex_*_test` (local :5433); el
 * recibo los exige con `--require` vía `pg-test-preflight.mjs`.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describeSuiteDatabase, loadLocalPgEnvIfNeeded } from "./pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "tests/ops");

if (!existsSync(dir)) {
  console.error("run-ops-tests: falta tests/ops/");
  process.exit(1);
}

const files = readdirSync(dir)
  .filter((f) => f.endsWith(".test.ts") || f.endsWith(".test.mjs"))
  .map((f) => relative(root, join(dir, f)).split("\\").join("/"))
  .sort();

if (files.length === 0) {
  console.error("run-ops-tests: no hay *.test.ts / *.test.mjs");
  process.exit(1);
}

loadLocalPgEnvIfNeeded();
{
  const db = describeSuiteDatabase("ops");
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
