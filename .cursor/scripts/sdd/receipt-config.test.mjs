// Configuración del recibo del repo: `test:paginas` queda cableado con preflight fail-closed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const receiptPath = join(here, "..", "..", "sdd.receipt.json");
const receipt = JSON.parse(readFileSync(receiptPath, "utf8"));
const gates = receipt.gates ?? {};

test("recibo: 21 gates (sin index de codegraph — ronda 6) con preflight --require en los gates de suite/BD", () => {
  assert.equal(Object.keys(gates).length, 21);
  assert.equal(
    gates["test:paginas"],
    'node scripts/pg-test-preflight.mjs --require --run "npm run test:paginas"',
  );
  assert.equal(
    gates["test:home-editable"],
    'node scripts/pg-test-preflight.mjs --require --run "npm run test:home-editable"',
  );
  assert.equal(
    gates["test:migrations"],
    'node scripts/pg-test-preflight.mjs --require --run "npm run test:migrations"',
  );
  assert.equal(
    gates["test:catalogo"],
    'node scripts/pg-test-preflight.mjs --require --run "npm run test:catalogo"',
  );
  assert.equal(
    gates["test:pg-isolation"],
    'node scripts/pg-test-preflight.mjs --require --run "npm run test:pg-isolation"',
  );
});
