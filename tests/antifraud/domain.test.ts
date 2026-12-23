/**
 * AC-S1…S7 — dominio puro: puntaje, decisión y conversión a BOB.
 * Sin BD, sin red: estos módulos son el objeto de mutación (A6).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { decideOutcome } from "../../src/features/antifraud/domain/decide.ts";
import {
  compareBobAmounts,
  toBob,
} from "../../src/features/antifraud/domain/money.ts";
import { assessFraudScore } from "../../src/features/antifraud/domain/score.ts";
import {
  emailDomain,
  fingerprintSha256,
  isOverCap,
  normalizeFingerprintHeader,
} from "../../src/features/antifraud/domain/edge-checks.ts";
import type {
  FraudSettingsSnapshot,
  FraudSignals,
} from "../../src/features/antifraud/domain/types.ts";

function settings(
  overrides: Partial<FraudSettingsSnapshot> = {},
): FraudSettingsSnapshot {
  return {
    enabled: true,
    highValueThresholdUsd: null,
    manualReviewThresholdUsd: null,
    highValueThresholdBob: "500.00",
    manualReviewThresholdBob: "1000.00",
    delayMinutes: 30,
    scoreDelayAt: 31,
    scoreHoldAt: 51,
    points: {
      highValue: 30,
      manualReview: 20,
      newAccount: 20,
      firstPurchase: 10,
      burst: 15,
      crypto: 5,
      ipBlocked: 0,
      disposableEmail: 0,
      multiAccount: 0,
    },
    newAccountMaxHours: 24,
    burstWindowMinutes: 60,
    burstCount: 3,
    blockIpEnabled: false,
    blockDisposableEmailEnabled: false,
    multiAccountEnabled: false,
    fingerprintEnabled: false,
    maxAccountsPerIp24h: 3,
    maxAccountsPerFingerprint: 1,
    multiAccountWindowHours: 24,
    ...overrides,
  };
}

function signals(overrides: Partial<FraudSignals> = {}): FraudSignals {
  return {
    amountBob: "100.00",
    paymentMethod: "qr_bob",
    accountAgeHours: 100,
    priorPaidLikeCount: 2,
    recentOrdersInWindow: 1,
    hardHold: false,
    hardHoldCodes: [],
    ...overrides,
  };
}

test("AC-S1 suma exacta y codes estables", () => {
  const out = assessFraudScore(
    signals({
      amountBob: "600.00",
      paymentMethod: "binance_pay",
      accountAgeHours: 2,
      priorPaidLikeCount: 0,
      recentOrdersInWindow: 3,
    }),
    settings(),
  );
  // 30 (alto valor) + 20 (cuenta nueva) + 10 (primera) + 15 (ráfaga) + 5 (cripto)
  assert.equal(out.score, 80);
  assert.deepEqual(out.codes, [
    "HIGH_VALUE",
    "NEW_ACCOUNT_OR_EMAIL",
    "FIRST_PURCHASE",
    "BURST_ORDERS",
    "CRYPTO_PAYMENT",
  ]);
});

test("AC-S2 monto ≥ revisión manual suma y retiene aunque el score sea bajo", () => {
  const out = assessFraudScore(signals({ amountBob: "1500.00" }), settings());
  assert.equal(out.score, 50); // 30 alto valor + 20 revisión manual
  assert.ok(out.codes.includes("MANUAL_REVIEW_AMOUNT"));
  assert.equal(
    decideOutcome({
      score: out.score,
      amountBob: "1500.00",
      signals: signals({ amountBob: "1500.00" }),
      settings: settings(),
    }),
    "retencion",
  );
});

test("AC-S3 banda media con delay>0 → demora; delay=0 → normal", () => {
  const input = {
    score: 35,
    amountBob: "100.00",
    signals: signals(),
  };
  assert.equal(decideOutcome({ ...input, settings: settings() }), "demora");
  assert.equal(
    decideOutcome({ ...input, settings: settings({ delayMinutes: 0 }) }),
    "normal",
  );
});

test("AC-S4 score ≥ banda alta → retención", () => {
  assert.equal(
    decideOutcome({
      score: 51,
      amountBob: "100.00",
      signals: signals(),
      settings: settings(),
    }),
    "retencion",
  );
  assert.equal(
    decideOutcome({
      score: 50,
      amountBob: "100.00",
      signals: signals(),
      settings: settings(),
    }),
    "demora",
  );
});

test("AC-S5 solo alto valor (30) con defaults → normal", () => {
  const s = signals({ amountBob: "600.00" });
  const out = assessFraudScore(s, settings());
  assert.equal(out.score, 30);
  assert.equal(
    decideOutcome({
      score: out.score,
      amountBob: s.amountBob,
      signals: s,
      settings: settings(),
    }),
    "normal",
  );
});

test("AC-S6 cripto suma; qr_bob y wallet no", () => {
  const crypto = assessFraudScore(
    signals({ paymentMethod: "binance_pay" }),
    settings(),
  );
  assert.equal(crypto.score, 5);
  assert.deepEqual(crypto.codes, ["CRYPTO_PAYMENT"]);
  for (const method of ["qr_bob", "wallet"]) {
    const out = assessFraudScore(signals({ paymentMethod: method }), settings());
    assert.equal(out.score, 0);
    assert.deepEqual(out.codes, []);
  }
});

test("AC-S5 pedidos USD comparan umbrales USD; pedidos BOB históricos comparan umbrales BOB", () => {
  const s = settings({
    highValueThresholdUsd: "50.00",
    manualReviewThresholdUsd: "100.00",
    highValueThresholdBob: "500.00",
    manualReviewThresholdBob: "1000.00",
  });
  const usdSignals = signals({
    currency: "USD",
    amountUsd: "100.00",
    amountBob: "696.00",
  });
  const usd = assessFraudScore(usdSignals, s);
  assert.equal(usd.score, 50);
  assert.deepEqual(usd.codes, ["HIGH_VALUE", "MANUAL_REVIEW_AMOUNT"]);
  assert.equal(
    decideOutcome({
      score: usd.score,
      amountBob: "696.00",
      currency: "USD",
      amountUsd: "100.00",
      signals: usdSignals,
      settings: s,
    }),
    "retencion",
  );

  const bobSignals = signals({ currency: "BOB", amountBob: "600.00" });
  const bob = assessFraudScore(bobSignals, s);
  assert.equal(bob.score, 30, "600 BOB no debe disparar el umbral USD de 100");
  assert.deepEqual(bob.codes, ["HIGH_VALUE"]);
  assert.equal(
    decideOutcome({
      score: bob.score,
      amountBob: "600.00",
      currency: "BOB",
      signals: bobSignals,
      settings: s,
    }),
    "normal",
  );
});

test("AC-S7 USD usa la tasa congelada inyectada; BOB no multiplica", () => {
  assert.equal(toBob({ amount: "100.00", currency: "BOB", frozenRate: "6.96" }), "100.00");
  assert.equal(toBob({ amount: "100.00", currency: "USD", frozenRate: "6.96" }), "696.00");
  // half-up a 2 decimales: 10.005 → 10.01
  assert.equal(toBob({ amount: "1.00", currency: "USD", frozenRate: "10.005" }), "10.01");
});

test("AC-S7 sin tasa congelada → null (fail-closed del caller)", () => {
  assert.equal(toBob({ amount: "100.00", currency: "USD", frozenRate: null }), null);
  assert.equal(toBob({ amount: "100.00", currency: "USD", frozenRate: "" }), null);
  assert.equal(toBob({ amount: "100.00", currency: "USD", frozenRate: "0" }), null);
  assert.equal(toBob({ amount: "100.00", currency: "USD", frozenRate: "-1" }), null);
});

test("AC-S9 hit duro B fuerza retención aunque el score sea bajo", () => {
  const s = signals({ hardHold: true, hardHoldCodes: ["IP_BLOCKED"] });
  const out = assessFraudScore(s, settings());
  assert.deepEqual(out.codes, ["IP_BLOCKED"]);
  assert.equal(
    decideOutcome({
      score: out.score,
      amountBob: s.amountBob,
      signals: s,
      settings: settings(),
    }),
    "retencion",
  );
});

test("knobs B nacen en 0: hit duro no inventa puntos", () => {
  const s = signals({
    hardHold: true,
    hardHoldCodes: ["DISPOSABLE_EMAIL", "MULTI_ACCOUNT_FINGERPRINT"],
  });
  const out = assessFraudScore(s, settings());
  assert.equal(out.score, 0);
  assert.deepEqual(out.codes, [
    "DISPOSABLE_EMAIL",
    "MULTI_ACCOUNT_FINGERPRINT",
  ]);
});

test("enabled=false → normal incluso con hard hold", () => {
  assert.equal(
    decideOutcome({
      score: 90,
      amountBob: "5000.00",
      signals: signals({ hardHold: true, hardHoldCodes: ["IP_BLOCKED"] }),
      settings: settings({ enabled: false }),
    }),
    "normal",
  );
});

test("umbrales NULL no comparan (no inventar umbral)", () => {
  const s = settings({
    highValueThresholdBob: null,
    manualReviewThresholdBob: null,
  });
  const out = assessFraudScore(signals({ amountBob: "999999.00" }), s);
  assert.equal(out.score, 0);
  assert.deepEqual(out.codes, []);
});

test("AC-S1/S2 umbrales inclusivos: monto == umbral suma", () => {
  const highValue = assessFraudScore(signals({ amountBob: "500.00" }), settings());
  assert.equal(highValue.score, 30);
  assert.deepEqual(highValue.codes, ["HIGH_VALUE"]);

  const manualReview = assessFraudScore(
    signals({ amountBob: "1000.00" }),
    settings(),
  );
  assert.equal(manualReview.score, 50); // 30 alto valor + 20 revisión manual
  assert.deepEqual(manualReview.codes, ["HIGH_VALUE", "MANUAL_REVIEW_AMOUNT"]);
});

test("cuenta nueva: edad nula o borde exacto no suman", () => {
  const nullAge = assessFraudScore(
    signals({ accountAgeHours: null }),
    settings(),
  );
  assert.equal(nullAge.score, 0);
  assert.deepEqual(nullAge.codes, []);

  const exactEdge = assessFraudScore(
    signals({ accountAgeHours: 24 }),
    settings(),
  );
  assert.equal(exactEdge.score, 0);
  assert.deepEqual(exactEdge.codes, []);
});

test("hardHoldCodes no duplica un code ya calculado", () => {
  const out = assessFraudScore(
    signals({
      paymentMethod: "binance_pay",
      hardHold: true,
      hardHoldCodes: ["CRYPTO_PAYMENT"],
    }),
    settings(),
  );
  assert.equal(out.score, 5);
  assert.deepEqual(out.codes, ["CRYPTO_PAYMENT"]);
});

test("ipBlocked suma solo con hit duro y valor > 0", () => {
  const s = settings({ points: { ...settings().points, ipBlocked: 40 } });

  const withHold = assessFraudScore(
    signals({ hardHold: true, hardHoldCodes: ["IP_BLOCKED"] }),
    s,
  );
  assert.equal(withHold.score, 40);
  assert.deepEqual(withHold.codes, ["IP_BLOCKED"]);

  const withoutHold = assessFraudScore(signals(), s);
  assert.equal(withoutHold.score, 0);
  assert.deepEqual(withoutHold.codes, []);
});

test("AC-S2 monto == revisión manual retiene aunque el score sea 0", () => {
  assert.equal(
    decideOutcome({
      score: 0,
      amountBob: "1000.00",
      signals: signals(),
      settings: settings(),
    }),
    "retencion",
  );
});

test("umbral de revisión manual NULL no compara ni rompe la decisión", () => {
  assert.equal(
    decideOutcome({
      score: 0,
      amountBob: "999999.00",
      signals: signals(),
      settings: settings({ manualReviewThresholdBob: null }),
    }),
    "normal",
  );
});

test("AC-S3 borde: score == banda media con delay>0 → demora", () => {
  assert.equal(
    decideOutcome({
      score: 31,
      amountBob: "100.00",
      signals: signals(),
      settings: settings(),
    }),
    "demora",
  );
});

test("AC-S7 trim, formato y cola decimal en BOB", () => {
  assert.equal(
    toBob({ amount: " 100.00 ", currency: "BOB", frozenRate: null }),
    "100.00",
  );
  assert.equal(toBob({ amount: "5", currency: "BOB", frozenRate: null }), "5.00");
  assert.equal(
    toBob({ amount: "0.5", currency: "BOB", frozenRate: null }),
    "0.50",
  );
  assert.equal(
    toBob({ amount: "0.05", currency: "BOB", frozenRate: null }),
    "0.05",
  );
  assert.equal(
    toBob({ amount: "1.005", currency: "BOB", frozenRate: null }),
    "1.00",
  );
});

test("AC-S7 decimal inválido → error estable, no NaN", () => {
  assert.throws(
    () => toBob({ amount: "abc", currency: "BOB", frozenRate: null }),
    /decimal inválido/,
  );
  assert.throws(
    () => toBob({ amount: "1.2.3", currency: "BOB", frozenRate: null }),
    /decimal inválido/,
  );
});

test("AC-S7 USD: producto sin fracción, escala exacta y half-up", () => {
  assert.equal(toBob({ amount: "100", currency: "USD", frozenRate: "7" }), "700.00");
  assert.equal(toBob({ amount: "1.5", currency: "USD", frozenRate: "2" }), "3.00");
  assert.equal(toBob({ amount: "1.2", currency: "USD", frozenRate: "1.2" }), "1.44");
  assert.equal(
    toBob({ amount: "0.01", currency: "USD", frozenRate: "0.5" }),
    "0.01",
  );
  assert.equal(
    toBob({ amount: "0.0049", currency: "USD", frozenRate: "1" }),
    "0.00",
  );
});

test("AC-S1 comparación decimal exacta sin float", () => {
  assert.equal(compareBobAmounts("1.5", "1.50"), 0);
  assert.equal(compareBobAmounts(" 1.50 ", "1.5"), 0);
  assert.equal(compareBobAmounts("100", "100.00"), 0);
  assert.equal(compareBobAmounts("10.00", "9.99"), 1);
  assert.equal(compareBobAmounts("9.99", "10.00"), -1);
});

test("AC-S9 rama ipBlocked: puntos B > 0 solo suman con hit duro", () => {
  // Sin guarda `> 0` (ck points_ip_blocked >= 0): con hit suma 25; sin hit no suma.
  // `hardHold` → `false` lo mata `conHit`; `hardHold` → `true` lo mata `sinHit`.
  const s = settings({ points: { ...settings().points, ipBlocked: 25 } });

  const conHit = assessFraudScore(
    signals({ hardHold: true, hardHoldCodes: ["IP_BLOCKED"] }),
    s,
  );
  assert.equal(conHit.score, 25);
  assert.deepEqual(conHit.codes, ["IP_BLOCKED"]);

  const sinHit = assessFraudScore(signals({ hardHold: false }), s);
  assert.equal(sinHit.score, 0);
  assert.deepEqual(sinHit.codes, []);
});

// ---------------------------------------------------------------------------
// Capa B pura: allowlist/hash/fingerprint, dominio de email y topes.
// ---------------------------------------------------------------------------

test("B fingerprint: normaliza trim y respeta allowlist de charset", () => {
  assert.equal(normalizeFingerprintHeader(undefined), null);
  assert.equal(normalizeFingerprintHeader(null), null);
  assert.equal(normalizeFingerprintHeader("  Abcdef.123_-:  "), "Abcdef.123_-:");
  assert.equal(normalizeFingerprintHeader("abcdefg1"), "abcdefg1");
  assert.equal(normalizeFingerprintHeader("abcdefg"), null); // 7 < mínimo
  assert.equal(normalizeFingerprintHeader("abcdefg1!"), null); // charset inválido
  assert.equal(normalizeFingerprintHeader(" has space "), null);
  assert.equal(normalizeFingerprintHeader("a".repeat(128)), "a".repeat(128));
  assert.equal(normalizeFingerprintHeader("a".repeat(129)), null);
});

test("B fingerprint: hash SHA-256 estable en hex", () => {
  assert.equal(
    fingerprintSha256("abc"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
  assert.equal(fingerprintSha256("abc").length, 64);
  assert.notEqual(fingerprintSha256("abc"), fingerprintSha256("abd"));
});

test("B dominio de email: extrae y normaliza sin inventar", () => {
  assert.equal(emailDomain("User@Example.COM"), "example.com");
  assert.equal(emailDomain("user@ example.com "), "example.com");
  assert.equal(emailDomain("a@b"), "b");
  assert.equal(emailDomain("sin-arroba"), null);
  assert.equal(emailDomain("@dominio.com"), null); // @ en posición 0
  assert.equal(emailDomain("usuario@"), null); // @ al final
  assert.equal(emailDomain("usuario@   "), null); // dominio vacío tras trim
});

test("B tope: inclusivo en el máximo permitido", () => {
  assert.equal(isOverCap(2, 3), false);
  assert.equal(isOverCap(3, 3), true);
  assert.equal(isOverCap(4, 3), true);
  assert.equal(isOverCap(0, 1), false);
  assert.equal(isOverCap(1, 1), true);
});
