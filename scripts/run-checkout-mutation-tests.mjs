#!/usr/bin/env node
/**
 * Suite Stryker checkout: SOLO units sin I/O (ms).
 * create-order.ts (orquestación PG) fuera del mutate set — cubierto por test:checkout nivel 3.
 * Si un run futuro reintroduce tests PG: concurrency 1 (BD compartida :5433) o BD por worker.
 */
import { spawnSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const files = [
  "tests/checkout/idempotency-stock.unit.test.ts",
  "tests/checkout/create-order-pure.unit.test.ts",
  "tests/checkout/order-access-token.unit.test.ts",
];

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
