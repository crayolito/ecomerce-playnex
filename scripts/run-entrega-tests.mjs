#!/usr/bin/env node
/**
 * Suite Entrega + Solicitudes (U5/U7/U8/U9). Corre tests/entrega/** y tests/chat/**.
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

const files = ["tests/entrega", "tests/chat"].flatMap((dir) => {
  const abs = join(root, dir);
  if (!existsSync(abs)) {
    console.error(`run-entrega-tests: falta ${dir}/`);
    process.exit(1);
  }
  return readdirSync(abs)
    .filter((f) => f.endsWith(".test.ts") || f.endsWith(".test.mjs"))
    .map((f) => relative(root, join(abs, f)).split("\\").join("/"));
});

if (files.length === 0) {
  console.error("run-entrega-tests: no hay *.test.ts / *.test.mjs");
  process.exit(1);
}
files.sort();

loadLocalPgEnvIfNeeded();
{
  // Un DSN inválido no debe salir como stack trace: mensaje + salida concreta.
  const db = describeSuiteDatabase("entrega");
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
