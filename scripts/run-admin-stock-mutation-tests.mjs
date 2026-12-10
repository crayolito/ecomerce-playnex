#!/usr/bin/env node
/**
 * Suite Stryker admin — dominios puros de stock propio (tasks U2.8).
 * Sin BD: los tests de `tests/admin/stock-domain.test.ts` son de contrato puro.
 * Corre un test por mutante (coverageAnalysis: off) para no depender de mapeos.
 */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const result = spawnSync(
  process.execPath,
  [
    "--import",
    "./scripts/stub-server-only.mjs",
    "--experimental-strip-types",
    "--test",
    "--test-concurrency=1",
    "tests/admin/stock-domain.test.ts",
  ],
  { cwd: root, stdio: "inherit", env: process.env, shell: false },
);
process.exit(result.status ?? 1);
