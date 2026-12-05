#!/usr/bin/env node
/**
 * Suite Stryker en 2 fases (no reemplaza run-catalogo-mutation-tests.mjs):
 * 1) Unitarios puros (sin playnex_test). Fallo → exit 1 sin abrir PG.
 * 2) Solo si (1) pasa: integración PG de price-resolver.
 *
 * Por qué: con testRunner "command", cada mutante paga el costo de toda la suite.
 * Matar mutantes en fase 1 evita ~20s de PG cuando el fallo ya está en decimal/FX/piso/uuid.
 */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertMutationDbUrl,
  clearInfraFail,
  handleSuiteResult,
} from "./mutation-infra-guard.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

clearInfraFail();

/** Tests Sin BD en price-resolver.test.ts (prefijos de nombre; no pisa "piso de costo:"). */
const UNIT_NAME_PATTERN =
  "^(códigos de precio|decimal:|fx:|piso:|moneda inválida|variantId que no es uuid|fuente del resolver)";

/** Integración playnex_test en el mismo archivo. */
const INTEGRATION_NAME_PATTERN =
  "^(manual|derived|piso de costo|invariante|modo inválido|variante deshabilitada|el resolver no escribe)";

function runNodeTest(args) {
  return spawnSync(
    process.execPath,
    [
      "--import",
      "./scripts/stub-server-only.mjs",
      "--experimental-strip-types",
      "--test",
      "--test-concurrency=1",
      ...args,
    ],
    {
      cwd: root,
      encoding: "utf8",
      env: process.env,
      shell: false,
      windowsHide: true,
    },
  );
}

function emit(result) {
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
}

// Fase 1a: promo (archivo entero; no toca PG).
const promo = runNodeTest(["tests/catalogo/promotion-price.characterization.test.ts"]);
emit(promo);
if ((promo.status ?? 1) !== 0) {
  handleSuiteResult(promo);
}

// Fase 1b: unitarios de price-resolver (mocks; el archivo se carga pero no abre pool).
const units = runNodeTest([
  "--test-name-pattern",
  UNIT_NAME_PATTERN,
  "tests/catalogo/price-resolver.test.ts",
]);
emit(units);
if ((units.status ?? 1) !== 0) {
  handleSuiteResult(units);
}

// Guard anti-remoto antes de abrir PG (fase 2).
assertMutationDbUrl(
  process.env.DATABASE_URL_TEST || process.env.DATABASE_URL,
  "2phase-pg",
);

// Fase 2: integración PG — solo si las fases 1 pasaron.
const integration = runNodeTest([
  "--test-name-pattern",
  INTEGRATION_NAME_PATTERN,
  "tests/catalogo/price-resolver.test.ts",
]);
emit(integration);
handleSuiteResult(integration);
