/**
 * S6 (`admin-catalogo-shopify-geo`): precedencia de moneda con país
 * cookie explícita > país > default efectivo del Admin. Puro, sin BD.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveEffectiveCurrency } from "../../src/lib/currency/effective-currency.ts";

const BOTH = ["BOB", "USD"] as const;

test("S6: la cookie explícita de moneda gana al país", () => {
  assert.equal(
    resolveEffectiveCurrency({
      cookie: "USD",
      country: "BO",
      adminDefault: "BOB",
      sellable: BOTH,
    }),
    "USD",
  );
  assert.equal(
    resolveEffectiveCurrency({
      cookie: "BOB",
      country: "US",
      adminDefault: "USD",
      sellable: BOTH,
    }),
    "BOB",
  );
});

test("S6: país BO sin cookie resuelve BOB si es vendible", () => {
  assert.equal(
    resolveEffectiveCurrency({
      cookie: null,
      country: "BO",
      adminDefault: "USD",
      sellable: BOTH,
    }),
    "BOB",
  );
});

test("S6: país no-BO (US/OTHER) sin cookie resuelve USD si es vendible", () => {
  for (const country of ["US", "OTHER", "AR", "ES"]) {
    assert.equal(
      resolveEffectiveCurrency({
        cookie: null,
        country,
        adminDefault: "BOB",
        sellable: BOTH,
      }),
      "USD",
      country,
    );
  }
});

test("S6: país no-BO sin USD vendible cae al default efectivo del Admin", () => {
  assert.equal(
    resolveEffectiveCurrency({
      cookie: null,
      country: "US",
      adminDefault: "BOB",
      sellable: ["BOB"],
    }),
    "BOB",
  );
  assert.equal(
    resolveEffectiveCurrency({
      cookie: null,
      country: "OTHER",
      adminDefault: "USD",
      sellable: ["BOB"],
    }),
    "BOB",
  );
  assert.equal(
    resolveEffectiveCurrency({
      cookie: null,
      country: "OTHER",
      adminDefault: "BOB",
      sellable: [],
    }),
    null,
  );
});

test("S6: country null conserva el default del Admin", () => {
  assert.equal(
    resolveEffectiveCurrency({
      cookie: null,
      country: null,
      adminDefault: "USD",
      sellable: BOTH,
    }),
    "USD",
  );
  assert.equal(
    resolveEffectiveCurrency({
      cookie: null,
      country: null,
      adminDefault: "BOB",
      sellable: BOTH,
    }),
    "BOB",
  );
});
