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

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const STRYKER_BIN = resolve(
  ROOT,
  "node_modules/@stryker-mutator/core/bin/stryker.js",
);

function loadLocalPgEnv() {
  const p = resolve(ROOT, "reports/mutation/local-pg.env");
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const k = line.slice(0, i);
    const v = line.slice(i + 1);
    if (!process.env[k]) process.env[k] = v;
  }
}

loadLocalPgEnv();
assertMutationDbUrl(process.env.DATABASE_URL_TEST || process.env.DATABASE_URL);
clearInfraFail();

const child = spawn(
  process.execPath,
  [STRYKER_BIN, "run", "stryker.checkout.config.json"],
  { cwd: ROOT, stdio: "inherit", env: process.env, shell: false },
);

child.on("exit", (code) => {
  if (existsSync(INFRA_FAIL_PATH)) process.exit(INFRA_FAIL_EXIT);
  process.exit(code ?? 1);
});
