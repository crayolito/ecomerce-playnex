// Configuración del recibo del repo: `test:paginas` queda cableado con preflight fail-closed.
// Ronda 7 (ODD): el recibo se parte en "gates" (rápidos, siempre) y "gatesSensibles" (BD real/build,
// solo cuando la unidad toca zona sensible). El total de gates no cambia.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const receiptPath = join(here, "..", "..", "sdd.receipt.json");
const receipt = JSON.parse(readFileSync(receiptPath, "utf8"));
const gates = receipt.gates ?? {};
const gatesSensibles = receipt.gatesSensibles ?? {};

test("recibo: 27 gates repartidos (6 rápidos + 21 sensibles — ronda 8 agrega schema-index a gates; hardening-observabilidad agrega test:observabilidad-db) con preflight --require en los gates de suite/BD", () => {
  assert.equal(Object.keys(gates).length + Object.keys(gatesSensibles).length, 27);
  assert.equal(Object.keys(gates).length, 6);
  assert.equal(Object.keys(gatesSensibles).length, 21);
  // Los rápidos: typecheck, lint, arch, unit, sdd-self-test. Nada de BD, build ni Docker.
  for (const cmd of Object.values(gates)) {
    assert.doesNotMatch(cmd, /pg-test-preflight|npm run build|pg-test-db\.integration|run-theme-tests|run-cuenta-tests/, `un gate rápido corre cosas de BD/build/Docker: ${cmd}`);
  }
  assert.equal(
    gatesSensibles["test:paginas"],
    'node scripts/pg-test-preflight.mjs --require --run "npm run test:paginas"',
  );
  assert.equal(
    gatesSensibles["test:home-editable"],
    'node scripts/pg-test-preflight.mjs --require --run "npm run test:home-editable"',
  );
  assert.equal(
    gatesSensibles["test:migrations"],
    'node scripts/pg-test-preflight.mjs --require --run "npm run test:migrations"',
  );
  assert.equal(
    gatesSensibles["test:catalogo"],
    'node scripts/pg-test-preflight.mjs --require --run "npm run test:catalogo"',
  );
  assert.equal(
    gatesSensibles["test:pg-isolation"],
    'node scripts/pg-test-preflight.mjs --require --run "npm run test:pg-isolation"',
  );
  assert.equal(
    gatesSensibles["test:observabilidad-db"],
    'node scripts/pg-test-preflight.mjs --require --run "npm run test:observabilidad-db"',
  );
  assert.equal(gatesSensibles["build"], "npm run build");
});
