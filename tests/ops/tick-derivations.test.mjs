/**
 * U2 — la config del scheduler y la doc derivan del registro (AC-OPS4, 18).
 * Si un valor aparece en la doc y no en el registro (o al revés), esto es rojo.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { CONFIG_KEYS, PROVIDER_KEY, configLines, loadRegistry } from "../../scripts/ops-tick-config.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const doc = readFileSync(join(root, "docs/ops/ticks.md"), "utf8");

const registry = (await loadRegistry()).filter((tick) => tick.status === "active");
const lines = await configLines();
const parsed = lines.map((line) => JSON.parse(line));

test("AC-OPS4: 7 líneas JSONL, ordenadas por id y con las llaves del contrato", () => {
  assert.equal(lines.length, 7);
  assert.equal(new Set(parsed.map((line) => line.id)).size, 7);
  const ids = parsed.map((line) => line.id);
  assert.deepEqual(ids, [...ids].sort());
  for (const line of parsed) {
    const expectedKeys = line.providerParam ? [...CONFIG_KEYS, PROVIDER_KEY] : CONFIG_KEYS;
    assert.deepEqual(Object.keys(line), expectedKeys, line.id);
    assert.equal(line.auth, "bearer:cron_secret");
    assert.equal(line.method, "POST");
    assert.equal(line.timeoutSeconds, 30);
    assert.deepEqual(line.failurePolicy, {
      ok: [200],
      retry: "next-cadence",
      noRetryOn: [401, 403],
      alertAfterMisses: 2,
    });
  }
  assert.deepEqual(
    parsed.filter((line) => line.providerParam).map((line) => line.id),
    ["provider-sync", "provider-tick"],
  );
});

test("AC-OPS4: la salida coincide con el registro (sin valores propios)", () => {
  for (const tick of registry) {
    const line = parsed.find((entry) => entry.id === tick.id);
    assert.ok(line, `falta ${tick.id}`);
    assert.equal(line.route, tick.route);
    assert.deepEqual(line.cadence, tick.cadence);
    assert.equal(line.onOverlap, tick.onOverlap);
    assert.equal(line.providerParam, tick.providerParam);
  }
});

test("AC-OPS4: la doc menciona las 7 rutas ni más ni menos", () => {
  const routes = new Set(doc.match(/\/api\/[a-z0-9\-/]+/g) ?? []);
  assert.deepEqual([...routes].sort(), registry.map((tick) => tick.route).sort());
  for (const tick of registry) {
    assert.ok(doc.includes(`\`${tick.id}\``), `doc sin ${tick.id}`);
    assert.ok(doc.includes(`${tick.cadence.minutes} min`), `doc sin cadencia de ${tick.id}`);
  }
  for (const tick of registry) {
    if (tick.overlap.scope === "fixed") {
      assert.ok(doc.includes(String(tick.overlap.key)), `doc sin la clave de ${tick.id}`);
    } else {
      assert.ok(doc.includes(tick.overlap.keyExpr), `doc sin keyExpr de ${tick.id}`);
    }
  }
});

test("AC-OPS4: la doc explica el fan-out por proveedor", () => {
  assert.match(doc, /un job por proveedor habilitado/);
  assert.match(doc, /provider_accounts\.enabled = true/);
  assert.match(doc, /\?provider=<name>/);
});
