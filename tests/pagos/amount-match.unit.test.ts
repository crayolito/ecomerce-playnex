/**
 * Montos de pago — R1–R5 (spec `pagos-montos`, AC-MON-01..13).
 *
 * Regresión que motivó la spec: `payments.amount_expected` llega como
 * `"10.00000000"`; el comparador de centavos devolvía `false` con el monto
 * idéntico y la confirmación de Binance Pay era inalcanzable.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  amountsMatch,
  classifyUsdPayment,
  PAYMENT_FAILURE_REASON,
} from "../../src/features/payments/lib/amount-match.ts";

const MATCH = "MATCH";
const MISMATCH = "MISMATCH";

function classify(input: {
  status?: string;
  currency?: string | null;
  amount: string | null;
  expected?: string;
  expectedCurrency?: string;
}) {
  return classifyUsdPayment({
    providerStatus: input.status ?? "PAID",
    providerCurrency: input.currency === undefined ? "USD" : input.currency,
    providerAmount: input.amount,
    expectedCurrency: input.expectedCurrency ?? "USD",
    expectedAmount: input.expected ?? "10.00000000",
  });
}

test("AC-MON-01 forma real numeric(20,8): equivalente de representación", () => {
  const pairs: Array<[string, string]> = [
    ["10.00000000", "10.00000000"],
    ["10.00000000", "10.00"],
    ["10.00000000", "10.0"],
    ["10.00000000", "10"],
    ["10.00000000", "010.00000000"],
    ["10.00000000", "10.000000000"],
  ];
  for (const [expected, received] of pairs) {
    assert.equal(
      amountsMatch(expected, received),
      MATCH,
      `${expected} vs ${received} debe ser MATCH`,
    );
    assert.equal(
      amountsMatch(received, expected),
      MATCH,
      `${received} vs ${expected} debe ser MATCH (simetría)`,
    );
  }
});

test("AC-MON-02 monto exacto: no se toca totalFee", () => {
  assert.equal(amountsMatch("10.00", "10.00"), MATCH);
  assert.equal(amountsMatch("9.99", "10.00"), MISMATCH);
  // El clasificador ignora totalFee por contrato (no forma parte de la entrada).
  assert.deepEqual(classify({ amount: "10.00", expected: "10.00" }), {
    result: "MATCH",
  });
});

test("AC-MON-03 un satoshi menos", () => {
  assert.equal(amountsMatch("10.00000000", "9.99999999"), MISMATCH);
  assert.equal(amountsMatch("0.01000000", "0.00999999"), MISMATCH);
});

test("AC-MON-04 un satoshi más", () => {
  assert.equal(amountsMatch("10.00000000", "10.00000001"), MISMATCH);
});

test("AC-MON-05 medio centavo (10.005) sin half-up", () => {
  assert.equal(amountsMatch("10.00500000", "10.00500000"), MATCH);
  assert.equal(amountsMatch("10.00000000", "10.00500000"), MISMATCH);
  assert.equal(amountsMatch("10.00500000", "10.00000000"), MISMATCH);
  assert.equal(amountsMatch("10.00", "10.005"), MISMATCH);
});

test("AC-MON-06 0.00999999", () => {
  assert.equal(amountsMatch("0.00999999", "0.00999999"), MATCH);
  assert.equal(amountsMatch("0.00999999", "0.01"), MISMATCH);
  assert.equal(amountsMatch("0.00999999", "0.00"), MISMATCH);
  assert.equal(amountsMatch("0.01000000", "0.00999999"), MISMATCH);
});

test("AC-MON-07 equivalencia solo USD fiat (nunca BOB ni settlement)", () => {
  assert.deepEqual(classify({ currency: "USDT", amount: "10.00000000" }), {
    result: "MISMATCH",
    reason: PAYMENT_FAILURE_REASON.CURRENCY_MISMATCH,
  });
  // 69.60 es el equivalente BOB: no es el total USD.
  assert.equal(amountsMatch("10.00", "69.60"), MISMATCH);
  // `payments.currency` distinto de USD también falla cerrado.
  assert.deepEqual(
    classify({ amount: "10.00000000", expectedCurrency: "BOB" }),
    { result: "MISMATCH", reason: PAYMENT_FAILURE_REASON.CURRENCY_MISMATCH },
  );
});

test("AC-MON-08 sin redondeo ni truncamiento", () => {
  for (const received of ["10.004", "10.005", "10.009"]) {
    assert.equal(amountsMatch("10.00", received), MISMATCH, received);
  }
  for (const received of ["9.996", "9.995"]) {
    assert.equal(amountsMatch("10.00", received), MISMATCH, received);
  }
  assert.equal(amountsMatch("0.01", "0.005"), MISMATCH);
});

test("AC-MON-09 parseo falla cerrado", () => {
  const invalid: Array<string | null> = [
    "1e1",
    "",
    " ",
    "10,00",
    "10.00.00",
    "NaN",
    "Infinity",
    "-10.00",
    "+10.00",
    "10.",
    ".5",
    null,
  ];
  for (const bad of invalid) {
    assert.equal(amountsMatch("10.00", bad), MISMATCH, `recibido ${String(bad)}`);
    assert.equal(amountsMatch(bad, "10.00"), MISMATCH, `esperado ${String(bad)}`);
  }
  // Solo whitespace externo se recorta.
  assert.equal(amountsMatch("  10.00 ", "10.00"), MATCH);
});

test("AC-MON-09 el motivo distingue ilegible de diferencia", () => {
  assert.deepEqual(classify({ amount: null }), {
    result: "MISMATCH",
    reason: PAYMENT_FAILURE_REASON.AMOUNT_UNPARSEABLE,
  });
  assert.deepEqual(classify({ amount: "1e1" }), {
    result: "MISMATCH",
    reason: PAYMENT_FAILURE_REASON.AMOUNT_UNPARSEABLE,
  });
  assert.deepEqual(classify({ amount: "9.99" }), {
    result: "MISMATCH",
    reason: PAYMENT_FAILURE_REASON.AMOUNT_MISMATCH,
  });
});

test("AC-MON-10 dominio numeric(20,8)", () => {
  assert.equal(
    amountsMatch("999999999999.99999999", "999999999999.99999999"),
    MATCH,
  );
  assert.equal(
    amountsMatch("999999999999.99999999", "999999999999.99999998"),
    MISMATCH,
  );
  // 13 dígitos enteros: fuera de numeric(20,8).
  assert.equal(amountsMatch("1000000000000.00000000", "1000000000000.00000000"), MISMATCH);
  // 9 decimales significativos: fuera de dominio.
  assert.equal(amountsMatch("0.000000001", "0.000000001"), MISMATCH);
  // Los ceros a la derecha no son significativos: 20,8 exacto sigue válido.
  assert.equal(amountsMatch("999999999999.999999990000", "999999999999.99999999"), MATCH);
  // Basta que UN lado esté fuera de dominio para fallar cerrado.
  assert.equal(amountsMatch("10.00000000", "1000000000000.00000000"), MISMATCH);
  assert.equal(amountsMatch("1000000000000.00000000", "10.00000000"), MISMATCH);
  assert.equal(amountsMatch("10.00000000", "0.000000001"), MISMATCH);
  assert.equal(amountsMatch("0.000000001", "10.00000000"), MISMATCH);
});

test("AC-MON-04/08: distinta escala nunca matchea", () => {
  // Escalas distintas: el escalado a la unidad común no puede perder dígitos.
  assert.equal(amountsMatch("1.2", "0.01"), MISMATCH);
  assert.equal(amountsMatch("0.01", "1.2"), MISMATCH);
  assert.equal(amountsMatch("1.20", "0.012"), MISMATCH);
  assert.equal(amountsMatch("12", "0.12"), MISMATCH);
});

test("tri-estado: NOT_YET no decide y no bloquea", () => {
  for (const status of ["PENDING", "PAY_SUCCESS", "UNKNOWN", ""]) {
    assert.deepEqual(classify({ status, amount: "10.00000000" }), {
      result: "NOT_YET",
    });
  }
});

test("tri-estado: MATCH con la forma real de la BD", () => {
  assert.deepEqual(classify({ amount: "10.00000000" }), { result: "MATCH" });
});

// --- Propiedades (deterministas, sin dependencias nuevas) -------------------

/** PRNG determinista (mulberry32): semilla fija = corrida reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(0x5eed_1234);
const pick = (max: number) => Math.floor(rand() * (max + 1));

/** Monto válido en dominio, con EXCESO de ceros a la derecha como los de la BD. */
function randomAmount(): string {
  const integer = pick(13) === 0 ? 0 : pick(999_999_999_999);
  const significant = pick(8);
  const extraZeros = pick(4);
  if (significant === 0) return `${integer}`; // sin punto: escala 0
  const digits = Array.from({ length: significant }, () => pick(9)).join("");
  const frac = `${digits}${"0".repeat(extraZeros)}`;
  return `${integer}.${frac}`;
}

/** Oráculo independiente del módulo: valor exacto en escala 1e-8. */
function exactKey(raw: string): bigint {
  const [integer, frac = ""] = raw.trim().split(".");
  return BigInt(integer + frac.padEnd(8, "0").slice(0, 8));
}

function withTrailingZeros(raw: string, zeros: number): string {
  if (zeros === 0) return raw;
  return raw.includes(".") ? `${raw}${"0".repeat(zeros)}` : `${raw}.${"0".repeat(zeros)}`;
}

function steppedByOneSatoshi(raw: string, direction: 1 | -1): string | null {
  const key = exactKey(raw) + BigInt(direction);
  if (key < BigInt(0)) return null;
  const digits = key.toString().padStart(9, "0");
  return `${digits.slice(0, -8)}.${digits.slice(-8)}`;
}

test("AC-MON-11 propiedad: MATCH ⇒ valores exactamente iguales (no falso positivo)", () => {
  const SAMPLES = 1200;
  for (let i = 0; i < SAMPLES; i += 1) {
    const a = randomAmount();
    const b = randomAmount();
    const result = amountsMatch(a, b);
    const equal = exactKey(a) === exactKey(b);
    if (result === MATCH) {
      assert.equal(equal, true, `falso positivo: ${a} vs ${b}`);
    }
    if (!equal) {
      assert.equal(result, MISMATCH, `debió ser MISMATCH: ${a} vs ${b}`);
    }
  }
});

test("AC-MON-12 propiedad: reflexividad, ceros a la derecha y simetría", () => {
  for (let i = 0; i < 400; i += 1) {
    const a = randomAmount();
    const b = randomAmount();
    assert.equal(amountsMatch(a, a), MATCH, `reflexiva: ${a}`);
    const padded = withTrailingZeros(a, pick(5));
    assert.equal(amountsMatch(a, padded), MATCH, `${a} vs ${padded}`);
    assert.equal(
      amountsMatch(a, b),
      amountsMatch(b, a),
      `simetría: ${a} vs ${b}`,
    );
  }
});

test("AC-MON-13 propiedad: un satoshi de diferencia nunca matchea", () => {
  for (let i = 0; i < 400; i += 1) {
    const a = randomAmount();
    const less = steppedByOneSatoshi(a, -1);
    const more = steppedByOneSatoshi(a, 1);
    if (less !== null) {
      assert.equal(amountsMatch(a, less), MISMATCH, `${a} vs ${less}`);
    }
    if (more !== null) {
      assert.equal(amountsMatch(a, more), MISMATCH, `${a} vs ${more}`);
    }
  }
});
