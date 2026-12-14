#!/usr/bin/env node
/**
 * Mutation del módulo de correo (Stryker) acotado a renderer, validación y
 * token del invitado. Wall clock propio: si Stryker se cuelga, el proceso
 * muere en vez de dejar un runner huérfano (misma higiene que
 * `run-cuenta-mutation.mjs`).
 */
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  INFRA_FAIL_EXIT,
  INFRA_FAIL_PATH,
  clearInfraFail,
} from "./mutation-infra-guard.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const STRYKER_BIN = resolve(ROOT, "node_modules/@stryker-mutator/core/bin/stryker.js");
const WALL_MS = 10 * 60 * 1000;
const REPORT_DIR = resolve(ROOT, "reports/mutation");
const WALL_LOG = resolve(REPORT_DIR, "email-wall.log");

function wallLog(line) {
  const msg = `[${new Date().toISOString()}] ${line}\n`;
  try {
    mkdirSync(REPORT_DIR, { recursive: true });
    appendFileSync(WALL_LOG, msg);
  } catch {
    writeFileSync(WALL_LOG, msg);
  }
  process.stdout.write(msg);
}

clearInfraFail();
wallLog("[mutation:email] start wall=10m concurrency=4 (renderer/validación/token) timeoutMS=20s");

const child = spawn(process.execPath, [STRYKER_BIN, "run", "stryker.email.config.json"], {
  cwd: ROOT,
  stdio: ["ignore", "inherit", "inherit"],
  env: { ...process.env, PYTHONUNBUFFERED: "1" },
  shell: false,
});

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
