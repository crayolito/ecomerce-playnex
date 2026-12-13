/**
 * T8 — AC-FX-01: antigüedad de la tasa computed server-side con cortes exactos.
 * Puro y sin DB: los bordes son el contrato de la política blanda.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fxFreshness } from "../../src/features/admin/lib/fx-freshness.ts";

const NOW = new Date("2026-12-13T12:00:00.000Z");
const hoursAgo = (hours: number, ms = 0) => new Date(NOW.getTime() - hours * 3_600_000 - ms).toISOString();

test("AC-FX-01: hasta 24 h es 'fresh' (borde 24 h incluido)", () => {
  assert.deepEqual(fxFreshness(hoursAgo(0), NOW), { state: "fresh", ageHours: 0 });
  const at24 = fxFreshness(hoursAgo(24), NOW);
  assert.equal(at24.state, "fresh");
  assert.equal(at24.ageHours, 24);
});

test("AC-FX-01: más de 24 h y hasta 72 h es 'review'", () => {
  assert.equal(fxFreshness(hoursAgo(24, 1), NOW).state, "review");
  assert.equal(fxFreshness(hoursAgo(48), NOW).state, "review");
  const at72 = fxFreshness(hoursAgo(72), NOW);
  assert.equal(at72.state, "review");
  assert.equal(at72.ageHours, 72);
});

test("AC-FX-01: más de 72 h es 'stale'", () => {
  assert.equal(fxFreshness(hoursAgo(72, 1), NOW).state, "stale");
  assert.equal(fxFreshness(hoursAgo(24 * 30), NOW).state, "stale");
});

test("AC-FX-03: bordes 23:59 / 24:00 / 71:59 / 72:00", () => {
  assert.equal(fxFreshness(hoursAgo(23, 59 * 60_000), NOW).state, "fresh");
  assert.equal(fxFreshness(hoursAgo(24), NOW).state, "fresh");
  assert.equal(fxFreshness(hoursAgo(71, 59 * 60_000), NOW).state, "review");
  const at72 = fxFreshness(hoursAgo(72), NOW);
  assert.equal(at72.state, "review");
  assert.equal(at72.ageHours, 72);
});

test("AC-FX-03: fecha inválida no se inventa una edad", () => {
  assert.deepEqual(fxFreshness("no-es-fecha", NOW), { state: "stale", ageHours: null });
});
