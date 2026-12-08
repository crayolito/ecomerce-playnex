import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveRefundDestination } from "../../src/features/payments/lib/refund-policy.ts";

test("resolveRefundDestination: user → wallet; guest → original_method", () => {
  assert.equal(resolveRefundDestination("u-1"), "wallet");
  assert.equal(resolveRefundDestination(null), "original_method");
});
