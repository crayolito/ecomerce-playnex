#!/usr/bin/env node
import { spawn } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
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
/** Límite duro de pared: mata el proceso si se excede. */
const WALL_MS = 15 * 60 * 1000;
const WALL_LOG = resolve(ROOT, "reports/mutation/checkout-wall.log");

function wallLog(line) {
  const msg = `[${new Date().toISOString()}] ${line}\n`;
  try {
    appendFileSync(WALL_LOG, msg);
  } catch {
    writeFileSync(WALL_LOG, msg);
  }
  // Sin buffer en stdout (TTY/heredero).
  process.stdout.write(msg);
}

loadLocalPgEnvIfNeeded();
assertMutationDbUrl(process.env.DATABASE_URL_TEST || process.env.DATABASE_URL);
clearInfraFail();
wallLog(
  "[mutation:checkout] start wall=15m concurrency=4 (units sin PG) timeoutMS=30s",
);

const child = spawn(
  process.execPath,
  [STRYKER_BIN, "run", "stryker.checkout.config.json"],
  {
    cwd: ROOT,
    stdio: ["ignore", "inherit", "inherit"],
    env: { ...process.env, PYTHONUNBUFFERED: "1", NODE_NO_WARNINGS: "0" },
    shell: false,
  },
);

let finished = false;
const timer = setTimeout(() => {
  if (finished) return;
  wallLog(`WALL_TIMEOUT exceeded ${WALL_MS}ms — SIGKILL stryker`);
  try {
    child.kill("SIGKILL");
  } catch {
    /* already dead */
  }
  process.exitCode = 124;
}, WALL_MS);
timer.unref?.();

child.on("exit", (code, signal) => {
  finished = true;
  clearTimeout(timer);
  if (existsSync(INFRA_FAIL_PATH)) {
    const body = readFileSync(INFRA_FAIL_PATH, "utf8");
    wallLog(`INFRA_FAIL\n${body}`);
    process.exit(INFRA_FAIL_EXIT);
  }
  if (process.exitCode === 124) {
    wallLog("exit 124 after wall kill");
    process.exit(124);
  }
  wallLog(`exit code=${code} signal=${signal ?? ""}`);
  process.exit(code ?? 1);
});
