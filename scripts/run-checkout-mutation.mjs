#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  INFRA_FAIL_PATH,
  INFRA_FAIL_EXIT,
  assertMutationDbUrl,
  clearInfraFail,
} from "./mutation-infra-guard.mjs";
import { loadLocalPgEnvIfNeeded } from "./pg-test-harness.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const STRYKER_BIN = resolve(
  ROOT,
  "node_modules/@stryker-mutator/core/bin/stryker.js",
);

loadLocalPgEnvIfNeeded();
assertMutationDbUrl(process.env.DATABASE_URL_TEST || process.env.DATABASE_URL);
clearInfraFail();
console.log(
  "[mutation:checkout] npx stryker run directo no está protegido; usá npm run mutation:checkout",
);

const child = spawn(
  process.execPath,
  [STRYKER_BIN, "run", "stryker.checkout.config.json"],
  { cwd: ROOT, stdio: "inherit", env: process.env, shell: false },
);

child.on("exit", (code) => {
  if (existsSync(INFRA_FAIL_PATH)) {
    console.error(readFileSync(INFRA_FAIL_PATH, "utf8"));
    process.exit(INFRA_FAIL_EXIT);
  }
  process.exit(code ?? 1);
});
