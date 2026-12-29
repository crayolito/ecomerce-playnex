/** Wallet view and topup input mode for the customer's effective currency (S9/S10). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Pool } from "pg";
import { resolveWalletView } from "../../src/lib/currency/wallet-money.ts";
import { runStartWalletTopupAction } from "../../src/features/cuenta/lib/wallet-topup-actions-core.ts";
import {
  checkTopupInput,
  topupCreditPreview,
  topupFormCopy,
  walletEntryTypeLabel,
  walletTopupActionErrorMessage,
} from "../../src/features/cuenta/lib/wallet-topup-presentation.ts";
import { validateTopupAmountUsd } from "../../src/features/payments/domain/wallet-topup.ts";
import type { CreateWalletTopupInput } from "../../src/features/payments/lib/wallet-topup.ts";

const pool = new Pool({ connectionString: "postgresql://unused:unused@127.0.0.1:1/unused" });

async function start(viewCurrency: "BOB" | "USD", amounts: { amountRaw: unknown; amountUsdRaw: unknown }) {
  const calls: CreateWalletTopupInput[] = [];
  const result = await runStartWalletTopupAction(amounts, {
    resolveUserId: async () => "u1",
    resolveIp: async () => null,
    resolveViewCurrency: async () => viewCurrency,
    correlationId: "corr-1",
    pool,
    createTopup: async (_deps, input) => {
      calls.push(input);
      return {
        token: "tok",
        created: true,
        topup: { status: "created", amountBob: "70.00", baseUsdt: "10.00", amountUsdtExpected: "10.001", fxRateToBob: "7.00", noteCode: "AAAAA", expiresAt: "", createdAt: "", confirmedAt: null, fixedQr: null, failureReason: null, reviewReason: null },
      };
    },
  });
  return { result, calls };
}

test("el servidor decide el modo de ingreso según la moneda efectiva", async () => {
  const usd = await start("USD", { amountRaw: null, amountUsdRaw: "10" });
  assert.equal(usd.calls[0].amountUsdRaw, "10");
  assert.equal(usd.calls[0].amountBobRaw, undefined);
  const bob = await start("BOB", { amountRaw: "70", amountUsdRaw: null });
  assert.equal(bob.calls[0].amountBobRaw, "70");
  assert.equal(bob.calls[0].amountUsdRaw, undefined);
  for (const [view, amounts] of [
    ["USD", { amountRaw: "70", amountUsdRaw: null }],
    ["BOB", { amountRaw: null, amountUsdRaw: "10" }],
    ["USD", { amountRaw: "70", amountUsdRaw: "10" }],
  ] as const) {
    const { result, calls } = await start(view, amounts);
    assert.equal(calls.length, 0);
    assert.ok(!result.ok);
    assert.ok(result.error.code);
    assert.ok(result.error.correlationId);
  }
});

test("formulario USD muestra límites convertidos y solo montos aceptados", () => {
  const view = resolveWalletView("USD", "6.96");
  const copy = topupFormCopy(view);
  assert.equal(copy.fieldName, "amountUsd");
  assert.equal(copy.label, "Monto en USD");
  assert.match(copy.hint, /USD 2,88/);
  assert.match(copy.hint, /USD 71,83/);
  assert.ok(copy.quickAmounts.length > 0);
  for (const amount of copy.quickAmounts) assert.ok(validateTopupAmountUsd(amount, "6.96").ok);
  assert.equal(checkTopupInput("71.83", view), true);
  assert.equal(checkTopupInput("71.84", view), false);
  assert.doesNotMatch(walletTopupActionErrorMessage("WALLET_TOPUP_INVALID_AMOUNT", null, view), /Bs/);
  assert.match(walletTopupActionErrorMessage("WALLET_TOPUP_DAILY_LIMIT", null, view), /USD 143,67/);
  assert.equal(topupCreditPreview("10", view), null);
});

test("formulario Bs anticipa el USD acreditado con la misma cotización del servidor", () => {
  const view = resolveWalletView("BOB", "6.96");
  assert.equal(topupFormCopy(view).fieldName, "amountBob");
  assert.equal(topupFormCopy(view).label, "Monto en Bs");
  assert.deepEqual(topupFormCopy(view).quickAmounts, ["20.00", "50.00", "100.00", "200.00", "500.00"]);
  assert.equal(checkTopupInput("100", view), true);
  assert.equal(topupCreditPreview("100", view), "USD 14,37");
  assert.equal(topupCreditPreview("5", view), null);
});

test("sin tasa el formulario no promete límites inventados", () => {
  const view = resolveWalletView("USD", null);
  const copy = topupFormCopy(view);
  assert.deepEqual(copy.quickAmounts, []);
  assert.equal(checkTopupInput("10", view), true);
  assert.equal(checkTopupInput("abc", view), false);
});

test("pantallas de cuenta usan la vista efectiva y marcan históricos", () => {
  assert.equal(walletEntryTypeLabel("currency_conversion"), "Conversión a USD");
  const page = readFileSync("src/app/(cuenta)/cuenta/billetera/page.tsx", "utf8");
  for (const token of ["loadWalletView", "formatWalletEntry(entry, view)", "WALLET_RATE_MISSING_NOTICE", "Histórico"]) {
    assert.ok(page.includes(token), token);
  }
  for (const file of ["src/app/(cuenta)/cuenta/page.tsx", "src/app/(cuenta)/cuenta/billetera/recarga/[token]/page.tsx"]) {
    assert.match(readFileSync(file, "utf8"), /loadWalletView/);
  }
});

test("guest refunds follow the view currency and checkout copy no longer says BOB", () => {
  assert.match(readFileSync("src/app/(shop)/pedido/[token]/page.tsx", "utf8"), /<GuestSupportPanel[^>]*viewCurrency=\{viewCurrency\}/);
  assert.doesNotMatch(readFileSync("src/features/checkout/lib/enabled-payment-methods.ts", "utf8"), /billetera en bolivianos/);
});
