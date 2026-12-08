#!/usr/bin/env node
/**
 * Desbloqueo APPLY-B cuando el Shell del agente está deadlocked.
 * Correr en la terminal interactiva del repo:
 *   node scripts/apply-b-resume.mjs
 *
 * Hace: install fingerprint → mutation:antifraud → test:antifraud → sdd:verify
 * Escribe evidencia en reports/apply-b-resume.json (el agente la lee después).
 * NO commitea. NO invoca stryker directo. NO usa --no-verify. NO toca VPS.
 */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(ROOT, "reports/apply-b-resume.json");
const MUT_JSON = resolve(ROOT, "reports/mutation/antifraud.json");
const WALL_LOG = resolve(ROOT, "reports/mutation/antifraud-wall.log");

function run(label, args, timeoutMs) {
  const started = Date.now();
  process.stdout.write(`\n=== ${label} ===\n`);
  const r = spawnSync("npm", args, {
    cwd: ROOT,
    encoding: "utf8",
    shell: true,
    timeout: timeoutMs,
    maxBuffer: 32 * 1024 * 1024,
    env: process.env,
  });
  const ms = Date.now() - started;
  const timedOut = r.error?.code === "ETIMEDOUT" || r.signal === "SIGTERM";
  const step = {
    label,
    cmd: `npm ${args.join(" ")}`,
    exit: timedOut ? 124 : (r.status ?? 1),
    ms,
    timedOut,
    stdoutTail: (r.stdout ?? "").slice(-6000),
    stderrTail: (r.stderr ?? "").slice(-3000),
    error: r.error ? String(r.error.message ?? r.error) : null,
  };
  process.stdout.write(
    `[${label}] exit=${step.exit} ms=${ms}${timedOut ? " TIMED_OUT" : ""}\n`,
  );
  return step;
}

const report = {
  startedAt: new Date().toISOString(),
  cwd: ROOT,
  steps: [],
  packageFingerprint: null,
  mutationSummary: null,
  wallLogTail: null,
  finishedAt: null,
  ok: false,
};

report.steps.push(
  run(
    "install-fingerprint",
    ["install", "@fingerprintjs/fingerprintjs@5.3.0", "--save-exact"],
    5 * 60 * 1000,
  ),
);

try {
  const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));
  report.packageFingerprint = pkg.dependencies?.["@fingerprintjs/fingerprintjs"] ?? null;
} catch (e) {
  report.packageFingerprint = `read_error:${e}`;
}

report.steps.push(
  run("mutation:antifraud", ["run", "mutation:antifraud"], 16 * 60 * 1000),
);

if (existsSync(MUT_JSON)) {
  try {
    const mut = JSON.parse(readFileSync(MUT_JSON, "utf8"));
    report.mutationSummary = {
      mutationScore: mut.mutationScore ?? null,
      killed: mut.killed ?? null,
      survived: mut.survived ?? null,
      noCoverage: mut.noCoverage ?? null,
      timeout: mut.timeout ?? null,
      totalMutants: mut.totalMutants ?? null,
      thresholds: mut.thresholds ?? null,
    };
  } catch (e) {
    report.mutationSummary = { parseError: String(e) };
  }
}
if (existsSync(WALL_LOG)) {
  report.wallLogTail = readFileSync(WALL_LOG, "utf8").slice(-2000);
}

report.steps.push(
  run("test:antifraud", ["run", "test:antifraud"], 10 * 60 * 1000),
);

report.steps.push(
  run("sdd:verify", ["run", "sdd:verify"], 25 * 60 * 1000),
);

report.finishedAt = new Date().toISOString();
report.ok = report.steps.every((s) => s.exit === 0);

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(report, null, 2));
process.stdout.write(`\nWrote ${OUT}\nok=${report.ok}\n`);
process.exit(report.ok ? 0 : 1);
