/**
 * U1 — formateador único de moneda (AC-SF-23). Sin default: la moneda es obligatoria.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  amountToCents,
  centsToAmount,
  compareAmounts,
  formatCents,
  formatMoney,
  formatStoreMoney,
  multiplyAmountByQuantity,
  normalizeStoreAmount,
} from "../../src/lib/currency/money.ts";

test("BOB y USD se formatean con su moneda, nunca con un default", () => {
  assert.equal(formatMoney("25.50", "BOB"), "Bs 25,50");
  assert.equal(formatMoney("25.5", "BOB"), "Bs 25,50");
  assert.equal(formatMoney("25", "USD"), "USD 25,00");
  assert.equal(formatCents(1347, "BOB"), "Bs 13,47");
  assert.equal(formatCents(0, "USD"), "USD 0,00");
});

test("centavos ↔ monto decimal son inversos", () => {
  assert.equal(amountToCents("0.01"), 1);
  assert.equal(amountToCents("10.00"), 1000);
  assert.equal(centsToAmount(1), "0.01");
  assert.equal(centsToAmount(1000), "10.00");
  assert.equal(centsToAmount(amountToCents("999.99")), "999.99");
});

test("total de línea multiplica por cantidad entera", () => {
  assert.equal(multiplyAmountByQuantity("25.50", 2), 5100);
  assert.throws(() => multiplyAmountByQuantity("25.50", 0));
  assert.throws(() => multiplyAmountByQuantity("25.50", 1.5));
});

test("monto inválido no se inventa", () => {
  assert.throws(() => amountToCents("25.555"));
  assert.throws(() => amountToCents("-1.00"));
  assert.throws(() => amountToCents("abc"));
});

test("montos extendidos de pagos se normalizan a 2 decimales sin float", () => {
  assert.equal(formatStoreMoney("10.00371", "USD"), "USD 10,00");
  assert.equal(formatStoreMoney("39.50000000", "BOB"), "Bs 39,50");
  assert.equal(formatStoreMoney("10.00000000", "USD"), "USD 10,00");
  assert.equal(formatStoreMoney("10.005", "USD"), "USD 10,01");
  assert.equal(
    normalizeStoreAmount("123456789012345678901234.999"),
    "123456789012345678901235.00",
  );
  assert.equal(
    formatStoreMoney("123456789012345678901234.999", "BOB"),
    "Bs 123.456.789.012.345.678.901.235,00",
  );
  assert.throws(() => normalizeStoreAmount("abc"));
  assert.throws(() => normalizeStoreAmount("1e3"));
  assert.throws(() => formatStoreMoney("-1.00", "USD"));
  // El contrato estricto de amountToCents sigue intacto.
  assert.throws(() => amountToCents("39.50000000"));
  assert.throws(() => amountToCents("10.00371"));
});

test("compareAmounts ordena por valor decimal", () => {
  assert.ok(compareAmounts("1.00", "1.01") < 0);
  assert.equal(compareAmounts("10.00", "10.0"), 0);
  assert.ok(compareAmounts("2.00", "1.99") > 0);
});
