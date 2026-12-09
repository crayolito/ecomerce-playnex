#!/usr/bin/env node
/**
 * Suite Antifraude (APPLY-A/A6). Corre tests/antifraud/**.
 * Los tests con BD se auto-gatean sin `playnex_test` (local :5433).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  describeSuiteDatabase,
  loadLocalPgEnvIfNeeded,
} from "./pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "tests/antifraud");
if (!existsSync(dir)) {
  console.error("run-antifraud-tests: falta tests/antifraud/");
  process.exit(1);
}
const files = readdirSync(dir)
  .filter((f) => f.endsWith(".test.ts") || f.endsWith(".test.mjs"))
  .map((f) => relative(root, join(dir, f)).split("\\").join("/"))
  .sort();

if (files.length === 0) {
  console.error("run-antifraud-tests: no hay *.test.ts / *.test.mjs");
  process.exit(1);
}

loadLocalPgEnvIfNeeded();
{
  // Un DSN inválido no debe salir como stack trace: mensaje + salida concreta.
  const db = describeSuiteDatabase("antifraud");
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
