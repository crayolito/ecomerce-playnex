/**
 * U1/U8 — money puro: compare + bobEquivalentFromUsd half-up + bordes.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  amountBobFromOrder,
  amountUsdFromOrder,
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

const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);
const HUNDRED = BigInt(100);
const ONE_MILLION = BigInt(1_000_000);

function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test("property: bobEquivalentFromUsd cumple half-up, formato y monotonicidad", () => {
  const rand = lcg(20261223);
  for (let iteration = 0; iteration < 300; iteration += 1) {
    const usdCents = BigInt(1 + Math.floor(rand() * 9_999_999));
    const amount = `${usdCents / HUNDRED}.${String(usdCents % HUNDRED).padStart(2, "0")}`;
    const fxMicros = BigInt(1_000_000 + Math.floor(rand() * 99_000_000));
    const fx = `${fxMicros / ONE_MILLION}.${String(fxMicros % ONE_MILLION).padStart(6, "0")}`;

    const out = bobEquivalentFromUsd(amount, fx);
    assert.match(out, /^\d+\.\d{2}$/);
    const outCents = BigInt(out.replace(".", ""));
    // Referencia racional exacta en centavos BOB: usdCents × fxMicros / 1e6.
    const numerator = usdCents * fxMicros;
    const quotient = numerator / ONE_MILLION;
    const remainder = numerator % ONE_MILLION;
    const expected = remainder * TWO >= ONE_MILLION ? quotient + ONE : quotient;
    assert.equal(outCents, expected, `${amount} × ${fx}`);
    assert.ok(outCents >= ZERO);

    const plusCents = usdCents + ONE;
    const plusAmount = `${plusCents / HUNDRED}.${String(plusCents % HUNDRED).padStart(2, "0")}`;
    const plusOut = bobEquivalentFromUsd(plusAmount, fx);
    assert.ok(
      BigInt(plusOut.replace(".", "")) >= outCents,
      `monotonicidad: ${plusAmount} × ${fx}`,
    );
  }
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

test("amountUsdFromOrder: USD keeps the total, BOB converts at the order rate", () => {
  assert.equal(amountUsdFromOrder({ currency: "USD", total: "12.5", fxRateToBob: "10" }), "12.50");
  assert.equal(amountUsdFromOrder({ currency: "BOB", total: "35.55", fxRateToBob: "10" }), "3.56");
});
