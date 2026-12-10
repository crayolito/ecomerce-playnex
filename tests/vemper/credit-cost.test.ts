import assert from "node:assert/strict";
import { test } from "node:test";
import { creditsToUsd, isCreditsRateUsable } from "../../src/features/vemper/domain/credit-cost.ts";

test("creditsToUsd: conversión half-up a 4 decimales", () => {
  assert.equal(creditsToUsd(1, "0.05"), "0.0500");
  assert.equal(creditsToUsd(3, "0.333333"), "1.0000");
  assert.equal(creditsToUsd(70, "0.0165"), "1.1550");
  assert.equal(creditsToUsd(0, "12.5"), "0.0000");
});

test("creditsToUsd: el quinto decimal decide el redondeo (half-up, no half-even)", () => {
  // 1 × 0.000050 = 0.00005 → 0.0001 (half-up); half-even daría 0.0000.
  assert.equal(creditsToUsd(1, "0.00005"), "0.0001");
  // 1 × 0.000049 = 0.000049 → 0.0000
  assert.equal(creditsToUsd(1, "0.000049"), "0.0000");
  // 1 × 0.00015 = 0.00015 → 0.0002
  assert.equal(creditsToUsd(1, "0.00015"), "0.0002");
});

test("creditsToUsd: sin tasa usable no hay costo (nunca se inventa)", () => {
  assert.equal(creditsToUsd(10, null), null);
  assert.equal(creditsToUsd(10, undefined), null);
  assert.equal(creditsToUsd(10, "0"), null);
  assert.equal(creditsToUsd(10, "-1"), null);
  assert.equal(creditsToUsd(10, "abc"), null);
  assert.equal(creditsToUsd(null, "0.5"), null);
  assert.equal(creditsToUsd("1.5", "0.5"), null);
});

test("creditsToUsd: determinista y sin notación científica en valores grandes", () => {
  const once = creditsToUsd(123456789, "999.999999");
  assert.equal(once, creditsToUsd(123456789, "999.999999"));
  assert.match(once ?? "", /^\d+\.\d{4}$/);
});

test("isCreditsRateUsable: sólo tasas positivas y parseables", () => {
  assert.equal(isCreditsRateUsable("0.05"), true);
  assert.equal(isCreditsRateUsable(0.05), true);
  assert.equal(isCreditsRateUsable("0"), false);
  assert.equal(isCreditsRateUsable(null), false);
  assert.equal(isCreditsRateUsable("x"), false);
});
