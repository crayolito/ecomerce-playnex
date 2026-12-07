/**
 * U1 — money puro: compare + bobEquivalentFromUsd half-up (AC-M3 / conversión).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  amountBobFromOrder,
  bobEquivalentFromUsd,
  compareDecimals,
} from "../../src/features/payments/lib/money.ts";

test("compareDecimals: orden e igualdad", () => {
  assert.equal(compareDecimals("10.00", "10.0"), 0);
  assert.equal(compareDecimals("9.99", "10.00"), -1);
  assert.equal(compareDecimals("10.01", "10.00"), 1);
});

test("bobEquivalentFromUsd half-up a 2 decimales", () => {
  // 10.00 × 6.96 = 69.60 exacto
  assert.equal(bobEquivalentFromUsd("10.00", "6.960000"), "69.60");
  // 1.005 × 1 = 1.005 → half-up → 1.01
  assert.equal(bobEquivalentFromUsd("1.005", "1"), "1.01");
  // 1.004 × 1 = 1.004 → half-up → 1.00
  assert.equal(bobEquivalentFromUsd("1.004", "1"), "1.00");
  // 7.15 × 6.96 = 49.764 → 49.76
  assert.equal(bobEquivalentFromUsd("7.15", "6.96"), "49.76");
  // 7.16 × 6.96 = 49.8336 → 49.83
  assert.equal(bobEquivalentFromUsd("7.16", "6.96"), "49.83");
});

test("amountBobFromOrder BOB vs USD", () => {
  assert.equal(
    amountBobFromOrder({
      currency: "BOB",
      total: "25.5",
      fxRateToBob: "6.960000",
    }),
    "25.50",
  );
  assert.equal(
    amountBobFromOrder({
      currency: "USD",
      total: "10.00",
      fxRateToBob: "6.960000",
    }),
    "69.60",
  );
});
