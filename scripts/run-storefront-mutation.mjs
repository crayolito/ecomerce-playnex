#!/usr/bin/env node
/**
 * Mutación storefront (T28). Solo módulos puros sin I/O; ver
 * `tests/storefront/stryker.config.json`. Equivalencias documentadas en
 * `specs/storefront/STATUS.md`.
 */
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  INFRA_FAIL_PATH,
  INFRA_FAIL_EXIT,
  clearInfraFail,
} from "./mutation-infra-guard.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const STRYKER_BIN = resolve(ROOT, "node_modules/@stryker-mutator/core/bin/stryker.js");
/** Límite duro de pared: mata el proceso si se excede. */
const WALL_MS = 10 * 60 * 1000;
const WALL_LOG = resolve(ROOT, "reports/mutation/storefront-wall.log");

function wallLog(line) {
  const msg = `[${new Date().toISOString()}] ${line}\n`;
  try {
    appendFileSync(WALL_LOG, msg);
  } catch {
    writeFileSync(WALL_LOG, msg);
  }
  process.stdout.write(msg);
}

clearInfraFail();
wallLog("[mutation:storefront] start wall=10m concurrency=4 timeoutMS=30s");

const child = spawn(
  process.execPath,
  [STRYKER_BIN, "run", "tests/storefront/stryker.config.json"],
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
    wallLog("INFRA_FAIL");
    process.exit(INFRA_FAIL_EXIT);
  }
  if (process.exitCode === 124) {
    wallLog("exit 124 after wall kill");
    process.exit(124);
  }
  wallLog(`exit code=${code} signal=${signal ?? ""}`);
  process.exit(code ?? 1);
});
