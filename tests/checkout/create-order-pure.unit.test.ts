/**
 * Unit (sin PG) — lógica pura de create-order (totales, FX freeze, party, plan reserva).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addLineToSubtotal,
  applyDiscountPct,
  costSnapshot,
  totalFromSubtotalCents,
} from "../../src/features/checkout/lib/create-order-money.ts";
import {
  audienceFor,
  buyerTypeOf,
  isStoreCurrency,
} from "../../src/features/checkout/lib/create-order-party.ts";
import { freezeFxRateToBob } from "../../src/features/checkout/lib/fx-freeze.ts";
import { planOwnStockReservations } from "../../src/features/checkout/lib/stock-reserve-plan.ts";
import { assertPaymentMethodAllowed } from "../../src/features/checkout/lib/method-matrix.ts";
import {
  CURRENCY_METHOD_MISMATCH,
  FX_RATE_MISSING,
  WALLET_NOT_FOR_GUEST,
} from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";

/**
 * AC-PRECIOS-6: el TTL dejó de ser constante de código (vive en `store_settings`).
 * Se reemplaza el assert de la constante por el contrato del descuento por audiencia.
 */
test("applyDiscountPct: 0 no cambia, 12.25% exacto y redondeo al centavo hacia arriba", () => {
  assert.equal(applyDiscountPct("100.00", "0"), "100.00");
  assert.equal(applyDiscountPct("100.00", "0.00"), "100.00");
  assert.equal(applyDiscountPct("100.00", "12.25"), "87.75");
  assert.equal(applyDiscountPct("10.00", "33.33"), "6.67"); // 6.667 → 6.67
  assert.equal(applyDiscountPct("0.01", "50"), "0.01"); // 0.005 → 0.01
  assert.throws(() => applyDiscountPct("10.00", "100"), /fuera de rango/);
  assert.throws(() => applyDiscountPct("10.00", "abc"), /inválido/);
});

test("isStoreCurrency solo BOB|USD", () => {
  assert.equal(isStoreCurrency("BOB"), true);
  assert.equal(isStoreCurrency("USD"), true);
  assert.equal(isStoreCurrency("VES"), false);
  assert.equal(isStoreCurrency(""), false);
});

test("audienceFor / buyerTypeOf", () => {
  assert.equal(audienceFor(null), "client");
  assert.equal(buyerTypeOf(null), "guest");
  assert.equal(
    audienceFor({ userId: "u1", role: "customer" }),
    "client",
  );
  assert.equal(
    buyerTypeOf({ userId: "u1", role: "customer" }),
    "customer",
  );
  assert.equal(
    audienceFor({ userId: "u2", role: "reseller" }),
    "reseller",
  );
  assert.equal(
    buyerTypeOf({ userId: "u2", role: "reseller" }),
    "reseller",
  );
});

test("freezeFxRateToBob: null → FX_RATE_MISSING; string se congela", () => {
  assert.throws(
    () => freezeFxRateToBob(null),
    (e: unknown) => e instanceof BusinessError && e.code === FX_RATE_MISSING,
  );
  assert.equal(freezeFxRateToBob("6.960000"), "6.960000");
});

test("addLineToSubtotal + totalFromSubtotalCents", () => {
  const a = addLineToSubtotal(0, "10.50", 2);
  assert.equal(a.lineCents, 2100);
  assert.equal(a.nextSubtotalCents, 2100);
  assert.equal(a.lineTotal, "21.00");
  const b = addLineToSubtotal(a.nextSubtotalCents, "1.00", 1);
  assert.equal(b.nextSubtotalCents, 2200);
  assert.equal(totalFromSubtotalCents(b.nextSubtotalCents), "22.00");
});

test("costSnapshot derived vs manual + null asimétricos", () => {
  assert.deepEqual(
    costSnapshot({
      priceMode: "manual",
      costAmount: null,
      costCurrency: null,
      fxRateToBob: "6.96",
      orderCurrency: "BOB",
    }),
    {
      costAmount: null,
      costCurrency: null,
      costFxRate: null,
      costBob: null,
    },
  );
  // Un solo null basta (mata || → && y cada lado false).
  assert.deepEqual(
    costSnapshot({
      priceMode: "manual",
      costAmount: null,
      costCurrency: "BOB",
      fxRateToBob: "6.96",
      orderCurrency: "BOB",
    }),
    {
      costAmount: null,
      costCurrency: null,
      costFxRate: null,
      costBob: null,
    },
  );
  assert.deepEqual(
    costSnapshot({
      priceMode: "manual",
      costAmount: "1.00",
      costCurrency: null,
      fxRateToBob: "6.96",
      orderCurrency: "BOB",
    }),
    {
      costAmount: null,
      costCurrency: null,
      costFxRate: null,
      costBob: null,
    },
  );

  const derivedBob = costSnapshot({
    priceMode: "derived",
    costAmount: "2.00",
    costCurrency: "BOB",
    fxRateToBob: "6.96",
    orderCurrency: "BOB",
  });
  assert.equal(derivedBob.costFxRate, "6.96");
  assert.equal(derivedBob.costBob, "2.00");

  const derivedUsd = costSnapshot({
    priceMode: "derived",
    costAmount: "1.00",
    costCurrency: "USD",
    fxRateToBob: "6.96",
    orderCurrency: "USD",
  });
  assert.equal(derivedUsd.costFxRate, "6.96");
  assert.equal(derivedUsd.costBob, "6.9600");
  assert.notEqual(derivedUsd.costBob, "1.00");

  const manualBob = costSnapshot({
    priceMode: "manual",
    costAmount: "5.00",
    costCurrency: "BOB",
    fxRateToBob: "6.96",
    orderCurrency: "BOB",
  });
  assert.equal(manualBob.costFxRate, null);
  assert.equal(manualBob.costBob, "5.00");

  const manualUsd = costSnapshot({
    priceMode: "manual",
    costAmount: "1.00",
    costCurrency: "USD",
    fxRateToBob: "6.96",
    orderCurrency: "USD",
  });
  assert.equal(manualUsd.costFxRate, null);
  assert.equal(manualUsd.costBob, "6.9600");
  assert.notEqual(manualUsd.costBob, "1.00");
});

test("planOwnStockReservations solo own_stock", () => {
  assert.deepEqual(
    planOwnStockReservations([
      { variantId: "a", quantity: 1, fulfillmentType: "manual_chat" },
      { variantId: "b", quantity: 2, fulfillmentType: "own_stock" },
      { variantId: "c", quantity: 3, fulfillmentType: "own_stock" },
    ]),
    [
      { variantId: "b", quantity: 2 },
      { variantId: "c", quantity: 3 },
    ],
  );
});

test("matriz moneda/método (puro)", () => {
  assert.throws(
    () =>
      assertPaymentMethodAllowed({
        currency: "BOB",
        methodCode: "binance_pay",
        isGuest: false,
      }),
    (e: unknown) =>
      e instanceof BusinessError && e.code === CURRENCY_METHOD_MISMATCH,
  );
  assert.throws(
    () =>
      assertPaymentMethodAllowed({
        currency: "BOB",
        methodCode: "wallet",
        isGuest: true,
      }),
    (e: unknown) =>
      e instanceof BusinessError && e.code === WALLET_NOT_FOR_GUEST,
  );
  assertPaymentMethodAllowed({
    currency: "USD",
    methodCode: "binance_pay",
    isGuest: true,
  });
});
