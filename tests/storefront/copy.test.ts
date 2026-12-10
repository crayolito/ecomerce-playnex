/**
 * U0 — catálogo de copy (AC-SF-24, AC-SF-33).
 * Un código sin copy es un fallo de venta: el test recorre la lista cerrada.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CHECKOUT_ERROR_CODES,
  CHECKOUT_ERROR_COPY,
  CHECKOUT_ERROR_FALLBACK,
  checkoutErrorCopy,
} from "../../src/features/checkout/lib/checkout-error-copy.ts";

const REQUIRED_CODES = [
  "UNAUTHENTICATED",
  "VALIDATION_FAILED",
  "INPUT_DATA_INVALID",
  "INPUT_SCHEMA_INVALID",
  "CAPTCHA_FAILED",
  "CURRENCY_METHOD_MISMATCH",
  "WALLET_NOT_FOR_GUEST",
  "IDEMPOTENCY_CONFLICT",
  "VARIANT_UNAVAILABLE",
  "INSUFFICIENT_STOCK",
  "GUEST_EMAIL_MISMATCH",
  "EMAIL_NOT_VERIFIED",
  "ORDER_NOT_FOUND",
  "ORDER_NOT_PAYABLE",
  "START_PAYMENT_FAILED",
  "PAYMENT_METHOD_DISABLED",
  "AMOUNT_MISMATCH",
  "WALLET_CURRENCY",
  "INSUFFICIENT_WALLET",
  "FX_RATE_MISSING",
  "VARIANT_PRICE_INCOMPLETE",
  "PRICE_CURRENCY_INVALID",
  "RATE_LIMITED",
  "REFUND_ITEM_NOT_IN_ORDER",
  "REFUND_ITEM_ALREADY_ACTIVE",
  "REFUND_EXCEEDS_ITEM_PAID",
];

test("los 23 códigos + 3 de reembolso tienen copy con título y severidad", () => {
  for (const code of REQUIRED_CODES) {
    const copy = CHECKOUT_ERROR_COPY[code];
    assert.ok(copy, `falta copy para ${code}`);
    assert.ok(copy.title.length > 0, `${code} sin título`);
    assert.ok(
      copy.severity === "inline" ||
        copy.severity === "banner" ||
        copy.severity === "page",
      `${code} con severidad inválida`,
    );
  }
  assert.equal(CHECKOUT_ERROR_CODES.length, REQUIRED_CODES.length);
});

test("código desconocido cae al fallback genérico", () => {
  assert.deepEqual(checkoutErrorCopy("PROXY_500"), CHECKOUT_ERROR_FALLBACK);
  assert.deepEqual(checkoutErrorCopy(null), CHECKOUT_ERROR_FALLBACK);
  assert.deepEqual(checkoutErrorCopy(undefined), CHECKOUT_ERROR_FALLBACK);
  assert.equal(CHECKOUT_ERROR_FALLBACK.title, "Algo salió mal");
});

test("código conocido devuelve su copy, nunca el fallback", () => {
  assert.equal(checkoutErrorCopy("ORDER_NOT_FOUND").title, "No encontramos ese pedido");
  assert.equal(checkoutErrorCopy("RATE_LIMITED").severity, "banner");
});
