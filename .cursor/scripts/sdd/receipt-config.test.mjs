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

test("recibo: 18 gates y test:paginas con preflight --require", () => {
  assert.equal(Object.keys(gates).length, 18);
  assert.equal(
    gates["test:paginas"],
    'node scripts/pg-test-preflight.mjs --require --run "npm run test:paginas"',
  );
});
