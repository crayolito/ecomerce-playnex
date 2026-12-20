/**
 * Precedencia de la moneda efectiva (spec `moneda-region`, D1/D10): cookie
 * vendible > país sugerido (v2) > default efectivo del Admin. Puro, sin BD.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseStoreCurrencyStrict,
  resolveCurrencySelector,
  resolveEffectiveCurrency,
  resolveEffectiveDefaultCurrency,
} from "../../src/lib/currency/effective-currency.ts";

const BOTH = ["BOB", "USD"] as const;

test("cookie vendible manda sobre el default del Admin (AC-MR-01)", () => {
  assert.equal(
    resolveEffectiveCurrency({
      cookie: "USD",
      country: null,
      adminDefault: "BOB",
      sellable: BOTH,
    }),
    "USD",
  );
  assert.equal(
    resolveEffectiveCurrency({
      cookie: "BOB",
      country: null,
      adminDefault: "USD",
      sellable: BOTH,
    }),
    "BOB",
  );
});

test("cookie de una moneda sin riel se ignora y cae al default efectivo (AC-MR-03/04)", () => {
  assert.equal(
    resolveEffectiveCurrency({
      cookie: "USD",
      country: null,
      adminDefault: "BOB",
      sellable: ["BOB"],
    }),
    "BOB",
  );
});

test("sin cookie: el default guardado si es vendible (AC-MR-01/43)", () => {
  assert.equal(
    resolveEffectiveCurrency({
      cookie: null,
      country: null,
      adminDefault: "USD",
      sellable: BOTH,
    }),
    "USD",
  );
});

test("default guardado no vendible → la otra moneda vendible, sin reescribir el valor (AC-MR-43)", () => {
  assert.equal(
    resolveEffectiveDefaultCurrency({ adminDefault: "USD", sellable: ["BOB"] }),
    "BOB",
  );
  assert.equal(
    resolveEffectiveDefaultCurrency({ adminDefault: "BOB", sellable: ["USD"] }),
    "USD",
  );
});

test("ninguna moneda vendible → null (tienda sin medio de pago)", () => {
  assert.equal(
    resolveEffectiveDefaultCurrency({ adminDefault: "BOB", sellable: [] }),
    null,
  );
  assert.equal(
    resolveEffectiveCurrency({
      cookie: "BOB",
      country: null,
      adminDefault: "USD",
      sellable: [],
    }),
    null,
  );
});

test("v2: el país sugiere BOB solo sin cookie y si BOB es vendible", () => {
  assert.equal(
    resolveEffectiveCurrency({
      cookie: null,
      country: "BO",
      adminDefault: "USD",
      sellable: BOTH,
    }),
    "BOB",
  );
  // La cookie siempre gana a la sugerencia.
  assert.equal(
    resolveEffectiveCurrency({
      cookie: "USD",
      country: "BO",
      adminDefault: "BOB",
      sellable: BOTH,
    }),
    "USD",
  );
  // Sin riel BOB, la sugerencia no puede forzar la moneda.
  assert.equal(
    resolveEffectiveCurrency({
      cookie: null,
      country: "BO",
      adminDefault: "USD",
      sellable: ["USD"],
    }),
    "USD",
  );
});

test("S6: país no-BO sugiere USD y cae al default efectivo si USD no es vendible", () => {
  assert.equal(
    resolveEffectiveCurrency({
      cookie: null,
      country: "US",
      adminDefault: "BOB",
      sellable: BOTH,
    }),
    "USD",
  );
  assert.equal(
    resolveEffectiveCurrency({
      cookie: null,
      country: "OTHER",
      adminDefault: "BOB",
      sellable: BOTH,
    }),
    "USD",
  );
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
});

test("cookie cruda inválida no se interpreta como moneda", () => {
  assert.equal(parseStoreCurrencyStrict("ARS"), null);
  assert.equal(parseStoreCurrencyStrict(""), null);
  assert.equal(parseStoreCurrencyStrict(undefined), null);
  assert.equal(parseStoreCurrencyStrict("usd"), null);
  assert.equal(parseStoreCurrencyStrict("USD"), "USD");
});

test("selector: con una sola moneda vendible no hay alternativas (AC-MR-03b)", () => {
  // Release 1: solo BOB cobrable, aunque la cookie diga USD.
  const state = resolveCurrencySelector({
    storedCookie: "USD",
    sellable: ["BOB"],
    serverCurrency: "BOB",
  });
  assert.deepEqual(state.options, ["BOB"]);
  assert.equal(state.selected, "BOB");
  assert.equal(state.canSwitch, false);
});

test("selector: con ambas vendibles la cookie manda (AC-MR-03b/AC-MR-03)", () => {
  const state = resolveCurrencySelector({
    storedCookie: "USD",
    sellable: BOTH,
    serverCurrency: "BOB",
  });
  assert.deepEqual(state.options, ["BOB", "USD"]);
  assert.equal(state.selected, "USD");
  assert.equal(state.canSwitch, true);
});

test("selector: sin cookie muestra la efectiva del servidor (AC-MR-03b)", () => {
  const state = resolveCurrencySelector({
    storedCookie: null,
    sellable: BOTH,
    serverCurrency: "BOB",
  });
  assert.equal(state.selected, "BOB");
  assert.equal(state.canSwitch, true);
});

test("selector: sin dato de cobrables no ofrece alternativas (AC-MR-03b)", () => {
  for (const sellable of [undefined, null, [] as const]) {
    const state = resolveCurrencySelector({
      storedCookie: "USD",
      sellable,
      serverCurrency: "BOB",
    });
    assert.deepEqual(state.options, ["BOB"]);
    assert.equal(state.selected, "BOB");
    assert.equal(state.canSwitch, false);
  }
});
