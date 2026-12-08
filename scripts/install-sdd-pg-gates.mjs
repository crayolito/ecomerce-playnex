#!/usr/bin/env node
/**
 * Instala/diagnostica las señales SDD de la infra de tests PG en `.cursor/`.
 *
 * El agente NO edita `.cursor/`: este script lo corre el DEV cuando decide aplicar
 * el recibo de `specs/infra-pg-tests/` (design §7).
 *
 * Uso:
 *   node scripts/install-sdd-pg-gates.mjs            # aplica (con backup previo)
 *   node scripts/install-sdd-pg-gates.mjs --check    # solo verifica; exit 1 si falta algo
 *
 * Qué hace:
 * - `.cursor/sdd.receipt.json`: `test:pg` → `npm run test:pg` (fail-closed vía
 *   preflight) y agrega las 5 suites, cada una con `--require --run`.
 * - `.cursor/sdd.paths.json`: señales de los scripts de test infra + patrones
 *   de puerto (PLAYNEX_TEST_PORT / 5434).
 * - Idempotente: correrlo dos veces no duplica nada. Backup `.bak-<timestamp>`.
 */
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const receiptPath = join(root, ".cursor", "sdd.receipt.json");
const pathsPath = join(root, ".cursor", "sdd.paths.json");

const GATES = {
  "test:pg": "npm run test:pg",
  "test:entrega": 'node scripts/pg-test-preflight.mjs --require --run "npm run test:entrega"',
  "test:pagos": 'node scripts/pg-test-preflight.mjs --require --run "npm run test:pagos"',
  "test:antifraude":
    'node scripts/pg-test-preflight.mjs --require --run "npm run test:antifraud"',
  "test:checkout": 'node scripts/pg-test-preflight.mjs --require --run "npm run test:checkout"',
  "test:acceso": 'node scripts/pg-test-preflight.mjs --require --run "npm run test:acceso"',
};

const PATHS = [
  "scripts/pg-test-harness.mjs",
  "scripts/pg-test-harness.test.mjs",
  "scripts/pg-grants.test.mjs",
  "scripts/pg-test-preflight.mjs",
  "scripts/pg-test-up.mjs",
  "scripts/pg-test-up.test.mjs",
  "scripts/pg-test-db.mjs",
  "scripts/pg-test-db.test.mjs",
  "scripts/pg-test-bootstrap.mjs",
  "scripts/pg-test-isolation.test.mjs",
  "scripts/install-sdd-pg-gates.mjs",
  "scripts/verify-migrations.mjs",
  "scripts/run-entrega-tests.mjs",
  "scripts/run-pagos-tests.mjs",
  "scripts/run-antifraud-tests.mjs",
  "scripts/run-checkout-tests.mjs",
  "scripts/run-acceso-tests.mjs",
  "docs/pg-test-local.md",
];

const DIFF_PATTERNS = [
  {
    regex: "process\\.env\\.PLAYNEX_TEST_PORT|PLAYNEX_TEST_PORT\\s*=\\s*process\\.env",
    reason: "puerto de test configurable: un solo contenedor/puerto 5433",
  },
  {
    regex: "\\b5434\\b",
    reason: "segundo puerto de test: prohibido; un solo 5433",
  },
];

const check = process.argv.includes("--check");

function readJson(path) {
  if (!existsSync(path)) {
    console.error(`✖ falta ${path}`);
    process.exit(1);
  }
  return JSON.parse(readFileSync(path, "utf8"));
}

function backup(path) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dest = `${path}.bak-${stamp}`;
  copyFileSync(path, dest);
  return dest;
}

function missingFromReceipt(cfg) {
  const gates = cfg.gates ?? {};
  return Object.entries(GATES).filter(([name, cmd]) => gates[name] !== cmd);
}

function missingFromPaths(cfg) {
  const spec = cfg.specRequired ?? {};
  const paths = spec.paths ?? [];
  const patterns = spec.diffPatterns ?? [];
  const missingPaths = PATHS.filter((p) => !paths.includes(p));
  const missingPatterns = DIFF_PATTERNS.filter(
    (want) => !patterns.some((p) => p.regex === want.regex),
  );
  return { missingPaths, missingPatterns, spec };
}

const receipt = readJson(receiptPath);
const pathsCfg = readJson(pathsPath);

const receiptGaps = missingFromReceipt(receipt);
const pathGaps = missingFromPaths(pathsCfg);

if (receiptGaps.length === 0 && pathGaps.missingPaths.length === 0 && pathGaps.missingPatterns.length === 0) {
  console.log("✔ gates SDD de infra-pg-tests ya aplicados (sin cambios)");
  process.exit(0);
}

if (check) {
  console.error("✖ faltan ajustes en .cursor/:");
  for (const [name] of receiptGaps) console.error(`   receipt: gate ${name}`);
  for (const p of pathGaps.missingPaths) console.error(`   paths: ${p}`);
  for (const p of pathGaps.missingPatterns) console.error(`   paths: diffPattern ${p.regex}`);
  console.error("\n   Aplicá: node scripts/install-sdd-pg-gates.mjs");
  process.exit(1);
}

console.log(`✔ backup ${backup(receiptPath)}`);
console.log(`✔ backup ${backup(pathsPath)}`);

if (receiptGaps.length) {
  receipt.gates = { ...(receipt.gates ?? {}), ...GATES };
  writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`);
  console.log(`✔ sdd.receipt.json: +${receiptGaps.map(([n]) => n).join(", +")}`);
}

if (pathGaps.missingPaths.length || pathGaps.missingPatterns.length) {
  pathsCfg.specRequired = {
    ...pathGaps.spec,
    paths: [...(pathGaps.spec.paths ?? []), ...pathGaps.missingPaths],
    diffPatterns: [...(pathGaps.spec.diffPatterns ?? []), ...pathGaps.missingPatterns],
  };
  writeFileSync(pathsPath, `${JSON.stringify(pathsCfg, null, 2)}\n`);
  if (pathGaps.missingPaths.length) {
    console.log(`✔ sdd.paths.json: +${pathGaps.missingPaths.length} rutas`);
  }
  if (pathGaps.missingPatterns.length) {
    console.log(`✔ sdd.paths.json: +${pathGaps.missingPatterns.length} diffPatterns`);
  }
}

console.log("OK — corré `npm run sdd:verify` para regenerar el recibo.");
