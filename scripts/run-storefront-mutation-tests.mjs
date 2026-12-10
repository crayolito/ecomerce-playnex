#!/usr/bin/env node
/**
 * Suite Stryker storefront: SOLO units sin I/O (ms).
 * Los módulos con PG (order-read, order-access) quedan fuera del mutate set:
 * los cubre `npm run test:storefront` contra :5433.
 */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const files = [
  "tests/storefront/expiry-countdown.test.ts",
  "tests/storefront/order-status-copy.test.ts",
  "tests/storefront/order-status-poller.test.ts",
  "tests/storefront/pdp-cta.test.ts",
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
