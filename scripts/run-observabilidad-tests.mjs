#!/usr/bin/env node
/**
 * Suite Observabilidad (`hardening-observabilidad`). Corre tests/observabilidad/*.test.ts.
 * Los tests con BD viven en `tests/observabilidad/db/` y se ejecutan con
 * `run-observabilidad-db-tests.mjs` (requieren PostgreSQL local efímero).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "tests/observabilidad");

if (!existsSync(dir)) {
  console.error("run-observabilidad-tests: falta tests/observabilidad/");
  process.exit(1);
}

const files = readdirSync(dir)
  .filter((f) => f.endsWith(".test.ts"))
  .map((f) => relative(root, join(dir, f)).split("\\").join("/"))
  .sort();

if (files.length === 0) {
  console.error("run-observabilidad-tests: no hay *.test.ts");
  process.exit(1);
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
