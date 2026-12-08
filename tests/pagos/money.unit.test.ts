/**
 * U1/U8 — money puro: compare + bobEquivalentFromUsd half-up + bordes.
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
  assert.equal(compareDecimals("1", "1.00"), 0);
  assert.equal(compareDecimals("0.1", "0.10"), 0);
});

test("compareDecimals: decimal inválido lanza", () => {
  assert.throws(() => compareDecimals("x", "1"), /decimal inválido/);
  assert.throws(() => compareDecimals("1", "-1"), /decimal inválido/);
  assert.throws(() => bobEquivalentFromUsd("1.2.3", "1"), /decimal inválido/);
});

test("bobEquivalentFromUsd half-up a 2 decimales", () => {
  assert.equal(bobEquivalentFromUsd("10.00", "6.960000"), "69.60");
  assert.equal(bobEquivalentFromUsd("1.005", "1"), "1.01");
  assert.equal(bobEquivalentFromUsd("1.004", "1"), "1.00");
  assert.equal(bobEquivalentFromUsd("7.15", "6.96"), "49.76");
  assert.equal(bobEquivalentFromUsd("7.16", "6.96"), "49.83");
  // productScale <= 2 (enteros y escala 1)
  assert.equal(bobEquivalentFromUsd("2", "3"), "6.00");
  assert.equal(bobEquivalentFromUsd("1", "1"), "1.00");
  assert.equal(bobEquivalentFromUsd("0", "6.96"), "0.00");
  assert.equal(bobEquivalentFromUsd("1.5", "2"), "3.00");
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
      currency: "BOB",
      total: "25",
      fxRateToBob: "6.960000",
    }),
    "25.00",
  );
  assert.equal(
    amountBobFromOrder({
      currency: "BOB",
      total: "25.555",
      fxRateToBob: "6.960000",
    }),
    "25.55",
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
