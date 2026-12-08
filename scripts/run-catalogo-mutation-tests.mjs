#!/usr/bin/env node
/** Suite acotada para Stryker: sin migration-0003 (down/up rompe el paralelismo de mutantes). */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertMutationDbUrl,
  clearInfraFail,
  handleSuiteResult,
} from "./mutation-infra-guard.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const files = [
  "tests/catalogo/promotion-price.characterization.test.ts",
  "tests/catalogo/price-resolver.test.ts",
];

clearInfraFail();
assertMutationDbUrl(
  process.env.DATABASE_URL_TEST || process.env.DATABASE_URL,
  "catalogo-mutation",
);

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
  {
    cwd: root,
    encoding: "utf8",
    env: process.env,
    shell: false,
    windowsHide: true,
  },
);
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
handleSuiteResult(result);
