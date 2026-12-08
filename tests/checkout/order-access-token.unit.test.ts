/**
 * Unit — token A no verifica hash B (timing-safe) → ORDER_NOT_FOUND.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { assertAccessTokenMatchesHash } from "../../src/features/checkout/lib/order-access.ts";
import { ORDER_NOT_FOUND } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import {
  generateOpaqueToken,
  verifyOpaqueToken,
} from "../../src/lib/tokens/opaque-token.ts";

test("token A vs hash B: verifyOpaqueToken false + ORDER_NOT_FOUND", () => {
  const a = generateOpaqueToken();
  const b = generateOpaqueToken();
  assert.equal(verifyOpaqueToken(a.plaintext, b.hash), false);
  assert.equal(verifyOpaqueToken(a.plaintext, a.hash), true);
  assert.throws(
    () => assertAccessTokenMatchesHash(a.plaintext, b.hash),
    (e: unknown) => e instanceof BusinessError && e.code === ORDER_NOT_FOUND,
  );
  assert.doesNotThrow(() => assertAccessTokenMatchesHash(a.plaintext, a.hash));
});
