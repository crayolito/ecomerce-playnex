/**
 * U0 — mapeo de ids de método UI ↔ backend (AC-SF-11).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  toMethodCode,
  toMethodUiId,
} from "../../src/features/cart-view/lib/method-id-map.ts";

test("ida y vuelta para los tres métodos", () => {
  assert.equal(toMethodCode("binance-pay"), "binance_pay");
  assert.equal(toMethodCode("qr-boliviano"), "qr_bob");
  assert.equal(toMethodCode("wallet"), "wallet");

  assert.equal(toMethodUiId("binance_pay"), "binance-pay");
  assert.equal(toMethodUiId("qr_bob"), "qr-boliviano");
  assert.equal(toMethodUiId("wallet"), "wallet");
});

test("ids desconocidos se rechazan en ambas direcciones", () => {
  assert.throws(() => toMethodCode("paypal"), /desconocido/);
  assert.throws(() => toMethodUiId("paypal"), /desconocido/);
});
