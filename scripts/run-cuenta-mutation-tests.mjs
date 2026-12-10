#!/usr/bin/env node
/**
 * Suite Stryker Cuenta: SOLO políticas puras (password y ventana de tokens).
 * Los flujos con BD quedan fuera del mutate set — se cubren con `test:cuenta`
 * contra `playnex_test` (consume/issue son SQL: Stryker no muta su semántica).
 */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const files = ["tests/cuenta/policy.unit.test.ts", "tests/cuenta/revocation.unit.test.ts"];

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
