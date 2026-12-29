/**
 * U1 — prorrateo puro: Σ por línea = pagado exacto, resto del redondeo a la última.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  RefundProrationError,
  refundableBobByLine,
  refundAmountUsd,
} from "../../src/features/payments/lib/refund-proration.ts";
import { fromCents, toCents } from "../../src/features/payments/lib/refund-state.ts";

const BOB = { currency: "BOB", fxRateToBob: "6.960000" } as const;

function sumCents(map: Record<string, string>): bigint {
  return Object.values(map).reduce((acc, value) => acc + toCents(value), BigInt(0));
}

test("línea única: el monto de la línea es el pagado", () => {
  const out = refundableBobByLine({
    ...BOB,
    lines: [{ itemId: "a", lineTotal: "10.00" }],
    paidBob: "10.00",
  });
  assert.deepEqual(out, { a: "10.00" });
});

test("resto del redondeo a la última línea (3 líneas iguales)", () => {
  const out = refundableBobByLine({
    ...BOB,
    lines: [
      { itemId: "a", lineTotal: "1.00" },
      { itemId: "b", lineTotal: "1.00" },
      { itemId: "c", lineTotal: "1.00" },
    ],
    paidBob: "10.00",
  });
  assert.deepEqual(out, { a: "3.33", b: "3.33", c: "3.34" });
  assert.equal(sumCents(out), toCents("10.00"));
});

test("descuento prorrateado por line_total", () => {
  const out = refundableBobByLine({
    ...BOB,
    lines: [
      { itemId: "a", lineTotal: "10.00" },
      { itemId: "b", lineTotal: "30.00" },
    ],
    paidBob: "32.00",
  });
  assert.deepEqual(out, { a: "8.00", b: "24.00" });
});

test("USD con fx congelado: convierte por línea y prorratea", () => {
  const out = refundableBobByLine({
    lines: [
      { itemId: "a", lineTotal: "10.00" },
      { itemId: "b", lineTotal: "10.00" },
    ],
    paidBob: "69.60",
    currency: "USD",
    fxRateToBob: "6.960000",
  });
  assert.deepEqual(out, { a: "34.80", b: "34.80" });
  assert.equal(sumCents(out), toCents("69.60"));
});

test("líneas desiguales con decimales: Σ exacto", () => {
  const out = refundableBobByLine({
    ...BOB,
    lines: [
      { itemId: "a", lineTotal: "0.01" },
      { itemId: "b", lineTotal: "0.02" },
      { itemId: "c", lineTotal: "0.03" },
    ],
    paidBob: "0.05",
  });
  assert.equal(sumCents(out), toCents("0.05"));
});

test("sin líneas o Σ line_total = 0 ⇒ error tipado", () => {
  assert.throws(
    () => refundableBobByLine({ ...BOB, lines: [], paidBob: "0.00" }),
    (err: unknown) =>
      err instanceof RefundProrationError &&
      err.code === "REFUND_NO_REFUNDABLE_LINES",
  );
  assert.throws(
    () =>
      refundableBobByLine({
        ...BOB,
        lines: [
          { itemId: "a", lineTotal: "0.00" },
          { itemId: "b", lineTotal: "0.00" },
        ],
        paidBob: "0.00",
      }),
    (err: unknown) => err instanceof RefundProrationError,
  );
});

function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test("property: Σ mapa = paidBob exacto y cada línea ≥ 0", () => {
  const rand = lcg(20261209);
  for (let iteration = 0; iteration < 300; iteration++) {
    const lineCount = 2 + Math.floor(rand() * 4);
    const weights: bigint[] = [];
    const lines: Array<{ itemId: string; lineTotal: string }> = [];
    let total = BigInt(0);
    for (let i = 0; i < lineCount; i++) {
      const weight = BigInt(100 + Math.floor(rand() * 9_900));
      weights.push(weight);
      total += weight;
      lines.push({ itemId: `item-${i}`, lineTotal: fromCents(weight) });
    }
    // El pagado es una fracción del total de líneas (descuento no negativo).
    const paidCents = (total * BigInt(50 + Math.floor(rand() * 51))) / BigInt(100);
    const paidBob = fromCents(paidCents);

    const map = refundableBobByLine({ ...BOB, lines, paidBob });
    assert.equal(sumCents(map), paidCents);
    for (const value of Object.values(map)) {
      assert.ok(toCents(value) >= BigInt(0), `línea negativa: ${value}`);
    }
  }
});

test("mitad exacta redondea hacia arriba (half-up, no banker's)", () => {
  const out = refundableBobByLine({
    ...BOB,
    lines: [
      { itemId: "a", lineTotal: "1.00" },
      { itemId: "b", lineTotal: "1.00" },
    ],
    paidBob: "0.01",
  });
  assert.deepEqual(out, { a: "0.01", b: "0.00" });
});

test("resto 3/6 redondea arriba (2×resto = divisor exacto)", () => {
  const out = refundableBobByLine({
    ...BOB,
    lines: [
      { itemId: "a", lineTotal: "3.00" },
      { itemId: "b", lineTotal: "3.00" },
    ],
    paidBob: "0.01",
  });
  assert.deepEqual(out, { a: "0.01", b: "0.00" });
});

test("resto bajo la mitad redondea abajo (1/4)", () => {
  const out = refundableBobByLine({
    ...BOB,
    lines: [
      { itemId: "a", lineTotal: "1.00" },
      { itemId: "b", lineTotal: "3.00" },
    ],
    paidBob: "0.01",
  });
  assert.deepEqual(out, { a: "0.00", b: "0.01" });
});

test("sin líneas: error de prorrateo propio (no el de Σ = 0)", () => {
  assert.throws(
    () => refundableBobByLine({ ...BOB, lines: [], paidBob: "0.00" }),
    (err: unknown) =>
      err instanceof RefundProrationError &&
      err.code === "REFUND_NO_REFUNDABLE_LINES" &&
      /sin líneas/.test(err.message),
  );
});

// Each path yields a different amount so a wrong branch cannot pass by coincidence.
const USD_REFUND = {
  currency: "USD",
  fxRateToBob: "7",
  amountBob: "10.00",
  line: { amountBob: "20.00", amountUsd: "3.00" },
  paidBob: "70.00",
  paidUsd: "10.00",
} as const;

test("refundAmountUsd: USD prorates over the line, BOB converts at the order rate", () => {
  assert.equal(refundAmountUsd(USD_REFUND), "1.50");
  assert.equal(refundAmountUsd({ ...USD_REFUND, currency: "BOB" }), "1.43");
});

test("refundAmountUsd: a missing or non-positive line falls back to the paid totals", () => {
  for (const line of [null, { amountBob: "0.00", amountUsd: "0.01" }, { amountBob: "-1.00", amountUsd: "0.01" }]) {
    assert.equal(refundAmountUsd({ ...USD_REFUND, paidBob: "80.00", line }), "1.25");
  }
});

test("refundAmountUsd: without a positive base it converts at the order rate", () => {
  for (const paidBob of ["0.00", "-5.00"]) {
    assert.equal(refundAmountUsd({ ...USD_REFUND, line: null, paidBob }), "1.43");
  }
});
