#!/usr/bin/env node
/**
 * Suite acotada para Stryker checkout (dinero / captcha / expire / acceso).
 */
import { spawnSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { assertMutationDbUrl } from "./mutation-infra-guard.mjs";
import { loadLocalPgEnvIfNeeded } from "./pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
loadLocalPgEnvIfNeeded();
assertMutationDbUrl(process.env.DATABASE_URL_TEST || process.env.DATABASE_URL);

/** Sin migration-0004: down/up rompe paralelismo/estado compartido (mismo criterio que catálogo). */
const files = [
  "tests/checkout/create-order.test.ts",
  "tests/checkout/expire-order.test.ts",
  "tests/checkout/turnstile.test.ts",
  "tests/checkout/order-access.test.ts",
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
