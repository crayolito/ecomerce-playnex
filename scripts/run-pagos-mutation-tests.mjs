#!/usr/bin/env node
/**
 * Suite Stryker pagos: SOLO units sin I/O PG (ms).
 * Orquestación create/confirm/refund con BD queda fuera del mutate set.
 */
import { spawnSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const files = [
  "tests/pagos/money.unit.test.ts",
  "tests/pagos/amount-match.unit.test.ts",
  "tests/pagos/binance.contract.test.ts",
  "tests/pagos/binance-sapi-pure.unit.test.ts",
  "tests/pagos/refund-policy.unit.test.ts",
  "tests/pagos/tick-auth.test.ts",
  "tests/pagos/late-payment-policy.test.ts",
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
