/** Pure USD wallet rules (S9/S10): conversion, refund proration, topup limits, display. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { bobEquivalentFromUsd } from "../../src/lib/currency/bob-equivalent.ts";
import {
  formatWalletAmount,
  formatWalletEntry,
  resolveWalletView,
  walletUsdFromBob,
} from "../../src/lib/currency/wallet-money.ts";
import * as proration from "../../src/features/payments/lib/refund-proration.ts";
import * as topup from "../../src/features/payments/domain/wallet-topup.ts";
import { fromCents, toCents } from "../../src/features/payments/lib/refund-state.ts";

function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}
const sum = (map: Record<string, string>) =>
  Object.values(map).reduce((acc, v) => acc + toCents(v), BigInt(0));

test("BOB→USD: half-up exacto, piso 0.01 para positivos y 0 solo para 0", () => {
  assert.equal(walletUsdFromBob("10.04", "8.000000"), "1.26");
  assert.equal(walletUsdFromBob("69.60", "6.96"), "10.00");
  assert.equal(walletUsdFromBob("12.50", "6.960000"), "1.80");
  assert.equal(walletUsdFromBob("0.01", "20"), "0.01");
  assert.equal(walletUsdFromBob("0.00", "20"), "0.00");
  assert.throws(() => walletUsdFromBob("1.00", "0"));
  assert.throws(() => walletUsdFromBob("-1.00", "7"));
});

test("prorrateo USD: pesos en USD y resto en la última línea", () => {
  const out = proration.refundableUsdByLine({
    lines: ["a", "b", "c"].map((itemId) => ({ itemId, lineTotal: "1.00" })),
    paidUsd: "2.00",
  });
  assert.deepEqual(out, { a: "0.67", b: "0.67", c: "0.66" });
  assert.throws(() => proration.refundableUsdByLine({ lines: [], paidUsd: "1.00" }), proration.RefundProrationError);
});

test("property: Σ reembolsos USD = total pagado, ninguna línea negativa", () => {
  const rand = lcg(20261228);
  for (let i = 0; i < 500; i++) {
    const tiny = i % 2 === 0;
    const weights = Array.from({ length: 1 + Math.floor(rand() * 8) }, () =>
      BigInt(1 + Math.floor(rand() * (tiny ? 6 : 50_000))),
    );
    const total = weights.reduce((a, b) => a + b, BigInt(0));
    const paid = BigInt(1) + BigInt(Math.floor(rand() * Number(total)));
    const out = proration.refundableUsdByLine({
      lines: weights.map((w, idx) => ({ itemId: `i${idx}`, lineTotal: fromCents(w) })),
      paidUsd: fromCents(paid),
    });
    assert.equal(sum(out), paid);
    for (const value of Object.values(out)) assert.ok(toCents(value) >= BigInt(0));
  }
});

test("reembolso USD parcial de una línea es proporcional a su parte BOB", () => {
  const base = { currency: "USD" as const, fxRateToBob: "10", line: { amountBob: "50.00", amountUsd: "5.00" }, paidBob: "100.00", paidUsd: "10.00" };
  assert.equal(proration.refundAmountUsd({ ...base, amountBob: "50.00" }), "5.00");
  assert.equal(proration.refundAmountUsd({ ...base, amountBob: "20.00" }), "2.00");
  assert.equal(proration.refundAmountUsd({ ...base, line: null, amountBob: "30.00" }), "3.00");
  assert.equal(proration.refundAmountUsd({ ...base, line: { amountBob: "0.01", amountUsd: "0.00" }, amountBob: "0.01" }), "0.01");
  assert.equal(proration.refundAmountUsd({ ...base, currency: "BOB", amountBob: "35.55" }), "3.56");
});

test("límites de recarga en USD: exactamente los centavos aceptados en BOB", () => {
  const limits = topup.topupLimitsUsd("10");
  assert.deepEqual(limits, { minUsd: "2.00", maxUsd: "50.00", dailyUsd: "100.00" });
  assert.deepEqual(topup.validateTopupAmountUsd("10", "6.96"), { ok: true, amountUsd: "10.00", amountBob: "69.60" });
  for (const bad of ["0", "-5", "1.001", "abc", "1e3", "99999999999999999999", null, 10]) {
    assert.equal(topup.validateTopupAmountUsd(bad, "6.96").ok, false);
  }
});

test("property: los límites USD mostrados se aceptan y un centavo afuera se rechaza", () => {
  const rand = lcg(77);
  const rates = ["6.96", "6.960000", "7", "12.345678", "1.5", "0.333333", "100"];
  for (let i = 0; i < 60; i++) rates.push((0.5 + rand() * 30).toFixed(6));
  for (const rate of rates) {
    const limits = topup.topupLimitsUsd(rate);
    assert.ok(limits);
    const min = toCents(limits.minUsd);
    const max = toCents(limits.maxUsd);
    const daily = toCents(limits.dailyUsd);
    assert.equal(topup.validateTopupAmountUsd(limits.minUsd, rate).ok, true, rate);
    assert.equal(topup.validateTopupAmountUsd(limits.maxUsd, rate).ok, true, rate);
    assert.equal(topup.validateTopupAmountUsd(fromCents(min - BigInt(1)), rate).ok, false, rate);
    assert.equal(topup.validateTopupAmountUsd(fromCents(max + BigInt(1)), rate).ok, false, rate);
    assert.equal(topup.wouldExceedDailyTopupLimit("0", bobEquivalentFromUsd(limits.dailyUsd, rate)), false);
    assert.equal(topup.wouldExceedDailyTopupLimit("0", bobEquivalentFromUsd(fromCents(daily + BigInt(1)), rate)), true);
  }
  assert.equal(topup.topupLimitsUsd(null), null);
});

test("vista: USD tal cual, Bs con la tasa vigente, sin tasa USD con aviso", () => {
  const usd = resolveWalletView("USD", "10");
  assert.equal(formatWalletAmount("1234.50", usd), "USD 1.234,50");
  assert.equal(usd.rateMissing, false);
  assert.equal(formatWalletAmount("10.00", resolveWalletView("BOB", "7")), "Bs 70,00");
  assert.equal(formatWalletAmount("10.00", resolveWalletView("BOB", "12")), "Bs 120,00");
  assert.equal(formatWalletAmount("-1.50", resolveWalletView("BOB", "10")), "Bs -15,00");
  assert.equal(formatWalletAmount("-1.50", usd), "USD -1,50");
  const missing = resolveWalletView("BOB", null);
  assert.equal(missing.currency, "USD");
  assert.equal(missing.rateMissing, true);
  assert.equal(formatWalletAmount("10.00", missing), "USD 10,00");
});

test("vista: movimientos previos a la conversión quedan en Bs como históricos", () => {
  const view = resolveWalletView("USD", "10");
  assert.deepEqual(
    formatWalletEntry({ kind: "historical", amountBob: "-20.00", balanceAfterBob: "80.00" }, view),
    { amount: "Bs -20,00", balanceAfter: "Bs 80,00", historical: true },
  );
  assert.deepEqual(
    formatWalletEntry({ kind: "usd", amountUsd: "5.00", balanceAfterUsd: "9.00" }, view),
    { amount: "USD 5,00", balanceAfter: "USD 9,00", historical: false },
  );
});
