/**
 * Riesgo de recargas (S7): reglas fijas siempre activas + motor existente
 * + fail-closed. Dominio puro.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assessTopupRisk,
  formatTopupReviewReason,
  parseTopupReviewReason,
  type TopupRiskFacts,
} from "../../src/features/antifraud/domain/topup-assessment.ts";
import type { FraudSettingsSnapshot } from "../../src/features/antifraud/domain/types.ts";

function settings(
  overrides: Partial<FraudSettingsSnapshot> = {},
): FraudSettingsSnapshot {
  return {
    enabled: true,
    highValueThresholdUsd: null,
    manualReviewThresholdUsd: null,
    highValueThresholdBob: null,
    manualReviewThresholdBob: null,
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

function facts(overrides: Partial<TopupRiskFacts> = {}): TopupRiskFacts {
  return {
    amountBob: "50.00",
    accountAgeHours: 200,
    priorConfirmedTopups: 3,
    topupsInLastHour: 1,
    ipBlocked: false,
    multiAccountIp: false,
    multiAccountFingerprint: false,
    ...overrides,
  };
}

test("recarga limpia con motor encendido → normal, sin retención", () => {
  const out = assessTopupRisk(facts(), settings());
  assert.equal(out.outcome, "normal");
  assert.equal(out.engineEnabled, true);
  assert.deepEqual(out.codes, ["CRYPTO_PAYMENT"]);
  assert.equal(out.score, 5);
});

test("regla fija (a): 3.ª recarga en la última hora → review aun con motor apagado", () => {
  const out = assessTopupRisk(
    facts({ topupsInLastHour: 3, amountBob: "50.00" }),
    settings({ enabled: false }),
  );
  assert.equal(out.outcome, "review");
  assert.ok(out.codes.includes("BURST_ORDERS"));
  assert.equal(out.engineEnabled, false);
  // 2 recargas en la hora no dispara la regla fija.
  const two = assessTopupRisk(
    facts({ topupsInLastHour: 2 }),
    settings({ enabled: false, burstCount: 99 }),
  );
  assert.equal(two.outcome, "normal");
});

test("regla fija (b): cuenta < 24 h y monto ≥ Bs 250 → review; < 250 no", () => {
  const high = assessTopupRisk(
    facts({ accountAgeHours: 5, amountBob: "250.00" }),
    settings({ enabled: false }),
  );
  assert.equal(high.outcome, "review");
  assert.ok(high.codes.includes("NEW_ACCOUNT_OR_EMAIL"));

  const lower = assessTopupRisk(
    facts({ accountAgeHours: 5, amountBob: "249.99" }),
    settings({ enabled: false }),
  );
  assert.equal(lower.outcome, "normal");

  const old = assessTopupRisk(
    facts({ accountAgeHours: 24, amountBob: "500.00" }),
    settings({ enabled: false }),
  );
  assert.equal(old.outcome, "normal");
});

test("regla fija (d): IP bloqueada → review aunque el motor esté apagado", () => {
  const out = assessTopupRisk(
    facts({ ipBlocked: true }),
    settings({ enabled: false }),
  );
  assert.equal(out.outcome, "review");
  assert.ok(out.codes.includes("IP_BLOCKED"));
});

test("motor encendido: monto alto / revisión manual / cuenta nueva / primera recarga puntúan y retienen", () => {
  const high = assessTopupRisk(
    facts({ amountBob: "500.00" }),
    settings({ highValueThresholdBob: "500.00" }),
  );
  assert.equal(high.outcome, "review");
  assert.ok(high.codes.includes("HIGH_VALUE"));

  const manual = assessTopupRisk(
    facts({ amountBob: "300.00" }),
    settings({ manualReviewThresholdBob: "300.00" }),
  );
  assert.equal(manual.outcome, "review");
  assert.ok(manual.codes.includes("MANUAL_REVIEW_AMOUNT"));

  const first = assessTopupRisk(
    facts({ priorConfirmedTopups: 0 }),
    settings({ scoreHoldAt: 10, scoreDelayAt: 5 }),
  );
  assert.equal(first.outcome, "review");
  assert.ok(first.codes.includes("FIRST_PURCHASE"));
  assert.ok(first.codes.includes("CRYPTO_PAYMENT"));
});

test("motor apagado sin reglas fijas → normal con SKIPPED (no aplica puntaje)", () => {
  const out = assessTopupRisk(
    facts({ amountBob: "500.00", priorConfirmedTopups: 0 }),
    settings({ enabled: false, manualReviewThresholdBob: "100.00" }),
  );
  assert.equal(out.outcome, "normal");
  assert.deepEqual(out.codes, ["SKIPPED"]);
  assert.equal(out.score, null);
});

test("fail-closed: settings ausente → review ASSESSMENT_FAILED", () => {
  const out = assessTopupRisk(facts(), null);
  assert.equal(out.outcome, "review");
  assert.deepEqual(out.codes, ["ASSESSMENT_FAILED"]);
  assert.equal(out.engineEnabled, false);
});

test("multicuenta solo aplica con el control activo y retiene con el motor encendido", () => {
  const hit = assessTopupRisk(
    facts({ multiAccountIp: true, amountBob: "50.00" }),
    settings({ multiAccountEnabled: true, scoreHoldAt: 999 }),
  );
  assert.equal(hit.outcome, "review");
  assert.ok(hit.codes.includes("MULTI_ACCOUNT_IP"));

  const off = assessTopupRisk(
    facts({ multiAccountIp: true, multiAccountFingerprint: true }),
    settings({ multiAccountEnabled: false, scoreHoldAt: 999 }),
  );
  assert.equal(off.outcome, "normal");
  assert.equal(off.codes.includes("MULTI_ACCOUNT_IP"), false);
});

test("banda media (demora) en recarga también va a review", () => {
  const out = assessTopupRisk(
    facts({ amountBob: "100.00" }),
    settings({ scoreDelayAt: 5, scoreHoldAt: 50, delayMinutes: 10 }),
  );
  assert.equal(out.outcome, "review");
});

test("formatTopupReviewReason / parseTopupReviewReason son estables", () => {
  const reason = formatTopupReviewReason([
    "NEW_ACCOUNT_OR_EMAIL",
    "HIGH_VALUE",
    "NEW_ACCOUNT_OR_EMAIL",
  ]);
  assert.equal(reason, "NEW_ACCOUNT_OR_EMAIL,HIGH_VALUE");
  assert.deepEqual(parseTopupReviewReason(reason), [
    "NEW_ACCOUNT_OR_EMAIL",
    "HIGH_VALUE",
  ]);
  assert.deepEqual(parseTopupReviewReason(null), []);
  assert.deepEqual(parseTopupReviewReason(" A, ,B,A "), ["A", "B"]);
});
