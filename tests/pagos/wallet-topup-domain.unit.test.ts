/**
 * Dominio puro de recarga de billetera (S2/S3/S5): monto, cotización USDT
 * con ceil BigInt, tope diario, vencimiento y ventana de matching.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  WALLET_TOPUP_DAILY_LIMIT_BOB,
  WALLET_TOPUP_MAX_BOB,
  WALLET_TOPUP_MIN_BOB,
  isCreditableTopupStatus,
  isOpenTopupStatus,
  isTopupCandidateWindow,
  isTopupLate,
  noteMatchesTopup,
  parseTopupAmountBob,
  quoteBaseUsdt,
  validateTopupAmountBob,
  wouldExceedDailyTopupLimit,
} from "../../src/features/payments/domain/wallet-topup.ts";

test("límites fijos: Bs 20 / Bs 500 / diario Bs 1000", () => {
  assert.equal(WALLET_TOPUP_MIN_BOB, "20.00");
  assert.equal(WALLET_TOPUP_MAX_BOB, "500.00");
  assert.equal(WALLET_TOPUP_DAILY_LIMIT_BOB, "1000.00");
});

test("parseTopupAmountBob normaliza hasta 2 decimales y rechaza inválidos", () => {
  assert.equal(parseTopupAmountBob("20"), "20.00");
  assert.equal(parseTopupAmountBob("20.5"), "20.50");
  assert.equal(parseTopupAmountBob(" 150.25 "), "150.25");
  for (const bad of [
    "",
    "20.",
    "20.555",
    "-20",
    "+20",
    "20,50",
    "1e2",
    "abc",
    "0",
    "0.00",
    null,
    20,
  ]) {
    assert.equal(parseTopupAmountBob(bad), null, `debe rechazar ${String(bad)}`);
  }
});

test("validateTopupAmountBob aplica rango inclusivo 20..500", () => {
  assert.deepEqual(validateTopupAmountBob("20"), { ok: true, amountBob: "20.00" });
  assert.deepEqual(validateTopupAmountBob("500.00"), { ok: true, amountBob: "500.00" });
  assert.deepEqual(validateTopupAmountBob("19.99"), { ok: false });
  assert.deepEqual(validateTopupAmountBob("500.01"), { ok: false });
  assert.deepEqual(validateTopupAmountBob("abc"), { ok: false });
});

test("quoteBaseUsdt: ceil exacto al centavo con BigInt", () => {
  // 100 / 6.96 = 14.367816... → 14.37
  assert.equal(quoteBaseUsdt("100.00", "6.960000"), "14.37");
  // 20 / 6.96 = 2.87356... → 2.88
  assert.equal(quoteBaseUsdt("20.00", "6.960000"), "2.88");
  // exacto: 69.60 / 6.96 = 10 → 10.00 (sin sumar centavo)
  assert.equal(quoteBaseUsdt("69.60", "6.960000"), "10.00");
  // 500 / 7.000000 = 71.42857... → 71.43
  assert.equal(quoteBaseUsdt("500.00", "7.000000"), "71.43");
  // tasa con más decimales: 10 / 3.333333 = 3.0000003 → 3.01
  assert.equal(quoteBaseUsdt("10.00", "3.333333"), "3.01");
  // valores inválidos → null (fail-closed)
  assert.equal(quoteBaseUsdt("100.00", "0"), null);
  assert.equal(quoteBaseUsdt("100.00", "abc"), null);
  assert.equal(quoteBaseUsdt("0", "6.96"), null);
});

test("wouldExceedDailyTopupLimit: permite exactamente 1000 y rechaza 1000.01", () => {
  assert.equal(wouldExceedDailyTopupLimit("0.00", "500.00"), false);
  assert.equal(wouldExceedDailyTopupLimit("500.00", "500.00"), false);
  assert.equal(wouldExceedDailyTopupLimit("500.01", "500.00"), true);
  assert.equal(wouldExceedDailyTopupLimit("999.99", "20.00"), true);
  // fail-closed ante datos no numéricos
  assert.equal(wouldExceedDailyTopupLimit("abc", "20.00"), true);
  assert.equal(wouldExceedDailyTopupLimit("0", "20.00"), false);
});

test("isTopupLate compara transactionTime contra expires_at", () => {
  const expires = new Date("2026-12-23T12:15:00.000Z");
  assert.equal(isTopupLate(expires, expires.getTime()), false);
  assert.equal(isTopupLate(expires, expires.getTime() + 1), true);
  assert.equal(isTopupLate(expires.toISOString(), expires.getTime() - 1), false);
});

test("noteMatchesTopup: nota ausente/vacía se acepta; si viene debe coincidir exacto", () => {
  assert.equal(noteMatchesTopup(null, "PX7K2"), true);
  assert.equal(noteMatchesTopup("", "PX7K2"), true);
  assert.equal(noteMatchesTopup("PX7K2", "PX7K2"), true);
  assert.equal(noteMatchesTopup("px7k2", "PX7K2"), false);
  assert.equal(noteMatchesTopup("PX7K2 extra", "PX7K2"), false);
  assert.equal(noteMatchesTopup("OTRO1", "PX7K2"), false);
});

test("isTopupCandidateWindow: 24 h previas y hasta 60 s después de la transacción", () => {
  const tx = Date.parse("2026-12-23T12:00:00.000Z");
  assert.equal(isTopupCandidateWindow(new Date(tx + 60_000), tx), true);
  assert.equal(isTopupCandidateWindow(new Date(tx + 60_001), tx), false);
  assert.equal(isTopupCandidateWindow(new Date(tx - 24 * 3_600_000), tx), true);
  assert.equal(isTopupCandidateWindow(new Date(tx - 24 * 3_600_000 - 1), tx), false);
  assert.equal(isTopupCandidateWindow("no-es-fecha", tx), false);
});

test("estados abiertos y acreditables", () => {
  assert.equal(isOpenTopupStatus("created"), true);
  assert.equal(isOpenTopupStatus("pending"), true);
  assert.equal(isOpenTopupStatus("review"), true);
  for (const s of ["confirmed", "late_confirmed", "expired", "mismatch", "rejected"]) {
    assert.equal(isOpenTopupStatus(s), false, `no abierto: ${s}`);
  }
  assert.equal(isCreditableTopupStatus("created"), true);
  assert.equal(isCreditableTopupStatus("pending"), true);
  assert.equal(isCreditableTopupStatus("review"), false);
  assert.equal(isCreditableTopupStatus("expired"), false);
});
