/**
 * Gate `order.paid` (APPLY-A/A2): evaluación pura y fail-closed.
 * Cubre AC-G1 (nunca libera por default) y AC-G2 (motor apagado ≠ evaluación).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { assessOrder } from "../../src/features/antifraud/application/assess-order.ts";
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

const baseFacts = {
  currency: "BOB" as const,
  total: "100.00",
  fxRateToBob: "6.960000",
  paymentMethod: "qr_bob",
  accountAgeHours: 200,
  priorPaidLikeCount: 3,
  recentOrdersInWindow: 1,
};

test("AC-G1 sin tasa congelada usable → CURRENCY_RATE_MISSING (no inventa monto)", () => {
  const out = assessOrder(
    { ...baseFacts, currency: "USD", fxRateToBob: "0" },
    settings(),
  );
  assert.equal(out.ok, false);
  if (out.ok) return;
  assert.equal(out.code, "CURRENCY_RATE_MISSING");
});

test("AC-G1 sin fila de settings → SETTINGS_MISSING (no asume umbrales)", () => {
  const out = assessOrder(baseFacts, null);
  assert.equal(out.ok, false);
  if (out.ok) return;
  assert.equal(out.code, "SETTINGS_MISSING");
});

test("AC-G1 pedido limpio → normal con score bajo", () => {
  const out = assessOrder(baseFacts, settings());
  assert.equal(out.ok, true);
  if (!out.ok) return;
  assert.equal(out.outcome, "normal");
  assert.equal(out.amountBob, "100.00");
  assert.deepEqual(out.score.codes, []);
});

test("AC-S2 monto ≥ revisión manual → retención aunque el score sea bajo", () => {
  const out = assessOrder(baseFacts, settings({ manualReviewThresholdBob: "100.00" }));
  assert.equal(out.ok, true);
  if (!out.ok) return;
  assert.equal(out.outcome, "retencion");
  assert.deepEqual(out.score.codes, ["MANUAL_REVIEW_AMOUNT"]);
});

test("AC-S3 banda media → demora; banda alta → retención", () => {
  const demora = assessOrder(baseFacts, settings({ scoreDelayAt: 0 }));
  assert.equal(demora.ok && demora.outcome, "demora");

  const hold = assessOrder(baseFacts, settings({ scoreHoldAt: 0 }));
  assert.equal(hold.ok && hold.outcome, "retencion");
});

test("AC-S5 pedido USD usa umbrales USD; BOB histórico usa umbrales BOB", () => {
  const config = settings({
    highValueThresholdUsd: "100.00",
    manualReviewThresholdUsd: "120.00",
    highValueThresholdBob: "50000.00",
    manualReviewThresholdBob: "60000.00",
  });
  const usd = assessOrder(
    {
      ...baseFacts,
      currency: "USD",
      total: "120.00",
      fxRateToBob: "6.960000",
    },
    config,
  );
  assert.equal(usd.ok, true);
  if (!usd.ok) return;
  assert.equal(usd.amountBob, "835.20");
  assert.equal(usd.outcome, "retencion");
  assert.deepEqual(usd.score.codes, ["HIGH_VALUE", "MANUAL_REVIEW_AMOUNT"]);

  const bob = assessOrder(baseFacts, config);
  assert.equal(bob.ok, true);
  if (!bob.ok) return;
  assert.equal(bob.outcome, "normal");
  assert.deepEqual(bob.score.codes, []);
});

test("AC-G2 enabled=false → normal incluso con hit duro (el caller marca skipped)", () => {
  const out = assessOrder(
    { ...baseFacts, hardHold: true, hardHoldCodes: ["IP_BLOCKED"] },
    settings({ enabled: false }),
  );
  assert.equal(out.ok, true);
  if (!out.ok) return;
  assert.equal(out.outcome, "normal");
});

test("AC-S9 hit duro B fuerza retención con settings habilitados", () => {
  const out = assessOrder(
    { ...baseFacts, hardHold: true, hardHoldCodes: ["IP_BLOCKED"] },
    settings(),
  );
  assert.equal(out.ok, true);
  if (!out.ok) return;
  assert.equal(out.outcome, "retencion");
  assert.deepEqual(out.score.codes, ["IP_BLOCKED"]);
});

test("AC-S7 USD usa la tasa congelada del pedido", () => {
  const out = assessOrder(
    { ...baseFacts, currency: "USD", total: "10.00", fxRateToBob: "6.960000" },
    settings(),
  );
  assert.equal(out.ok, true);
  if (!out.ok) return;
  assert.equal(out.amountBob, "69.60");
});
