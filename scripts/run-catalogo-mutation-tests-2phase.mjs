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

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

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
    { cwd: root, stdio: "inherit", env: process.env, shell: false },
  );
}

// Fase 1a: promo (archivo entero; no toca PG).
const promo = runNodeTest(["tests/catalogo/promotion-price.characterization.test.ts"]);
if ((promo.status ?? 1) !== 0) {
  process.exit(promo.status ?? 1);
}

// Fase 1b: unitarios de price-resolver (mocks; el archivo se carga pero no abre pool).
const units = runNodeTest([
  "--test-name-pattern",
  UNIT_NAME_PATTERN,
  "tests/catalogo/price-resolver.test.ts",
]);
if ((units.status ?? 1) !== 0) {
  process.exit(units.status ?? 1);
}

// Fase 2: integración PG — solo si las fases 1 pasaron.
const integration = runNodeTest([
  "--test-name-pattern",
  INTEGRATION_NAME_PATTERN,
  "tests/catalogo/price-resolver.test.ts",
]);

process.exit(integration.status ?? 1);
