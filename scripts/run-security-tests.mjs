#!/usr/bin/env node
/**
 * Suite de cabeceras y CSP (`hardening-seguridad-web`). Sin BD.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "tests/security");

if (!existsSync(dir)) {
  console.error("run-security-tests: falta tests/security/");
  process.exit(1);
}

const files = readdirSync(dir)
  .filter((f) => f.endsWith(".test.ts"))
  .map((f) => relative(root, join(dir, f)).split("\\").join("/"))
  .sort();

if (files.length === 0) {
  console.error("run-security-tests: no hay *.test.ts");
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
