/**
 * AC-R2-4 — copy de ORDER_NOT_PAYABLE con título y acción claros para la UI.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkoutErrorCopy } from "../../src/features/checkout/lib/checkout-error-copy.ts";

test("ORDER_NOT_PAYABLE tiene título y acción claros", () => {
  const copy = checkoutErrorCopy("ORDER_NOT_PAYABLE");
  assert.ok(copy.title.length > 0);
  assert.ok(copy.action && copy.action.length > 0);
  assert.notEqual(copy.title, checkoutErrorCopy("UNKNOWN_ERROR").title);
  assert.match(copy.title, /no admite pago/i);
});
