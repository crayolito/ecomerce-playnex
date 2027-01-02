import assert from "node:assert/strict";
import { test } from "node:test";
import { formatOrderAmount } from "../../src/features/admin/lib/order-format.ts";

test("formatOrderAmount tolera montos Binance de más de 2 decimales y muestra 2 decimales", () => {
  assert.equal(formatOrderAmount("6.00574", "USD"), "USD 6,01");
  assert.equal(formatOrderAmount("5.50258", "USD"), "USD 5,50");
  assert.equal(formatOrderAmount("30.00", "USD"), "USD 30,00");
  assert.equal(formatOrderAmount("41.76480000", "BOB"), "Bs 41,76");
});

test("formatOrderAmount conserva monedas no de tienda", () => {
  assert.equal(formatOrderAmount("6.00574", "EUR"), "EUR 6.00574");
});
