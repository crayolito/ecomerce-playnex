#!/usr/bin/env node
/**
 * Wrapper seguro para mutation catálogo.
 * Uso: node scripts/run-stryker-catalogo.mjs [2phase|daily|gate]
 *
 * npx stryker run directo NO está protegido (no borra/chequea INFRA_FAIL ni
 * fuerza el guard de loopback en el wrapper). Preferí estos scripts npm.
 */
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

const MODE = (process.argv[2] || "daily").toLowerCase();
const CONFIGS = {
  daily: "stryker.catalogo.config.json",
  "2phase": "stryker.catalogo.2phase.config.json",
  gate: "stryker.catalogo.gate.config.json",
};
const configRel = CONFIGS[MODE];
if (!configRel) {
  console.error(
    `Uso: node scripts/run-stryker-catalogo.mjs <daily|2phase|gate>\nModo desconocido: ${MODE}`,
  );
  process.exit(2);
}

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
clearInfraFail();

const url = process.env.DATABASE_URL_TEST || process.env.DATABASE_URL;
const info = assertMutationDbUrl(url, `mutation:${MODE}`);
console.log(
  `[mutation:${MODE}] BD host=${info.host} port=${info.port} db=${info.db} config=${configRel}`,
);
console.log(
  `[mutation:${MODE}] nota: \`npx stryker run\` directo no está protegido por INFRA_FAIL/guard; usá npm run mutation:catalogo*`,
);

if (!existsSync(STRYKER_BIN)) {
  console.error(`faltan bin Stryker: ${STRYKER_BIN}`);
  process.exit(127);
}

const child = spawn(process.execPath, [STRYKER_BIN, "run", configRel], {
  cwd: ROOT,
  env: process.env,
  stdio: "inherit",
  windowsHide: true,
});

child.on("close", (code) => {
  if (existsSync(INFRA_FAIL_PATH)) {
    console.error(
      `[mutation:${MODE}] INFRA_FAIL presente — resultado inválido (infra, no mutante). exit=${INFRA_FAIL_EXIT}`,
    );
    console.error(readFileSync(INFRA_FAIL_PATH, "utf8"));
    process.exit(INFRA_FAIL_EXIT);
  }
  process.exit(code ?? 1);
});
