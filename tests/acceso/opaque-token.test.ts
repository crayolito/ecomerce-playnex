import assert from "node:assert/strict";
import { test } from "node:test";
import {
  OPAQUE_TOKEN_BYTE_LENGTH, OPAQUE_TOKEN_HASH_BYTE_LENGTH,
  generateOpaqueToken, hashOpaqueToken, verifyOpaqueToken,
} from "../../src/lib/tokens/opaque-token.ts";

test("AC-S3.1 256 bits", () => {
  const { plaintext, hash } = generateOpaqueToken();
  assert.equal(Buffer.from(plaintext, "base64url").length, OPAQUE_TOKEN_BYTE_LENGTH);
  assert.equal(hash.length, OPAQUE_TOKEN_HASH_BYTE_LENGTH);
});
test("AC-S3.2 hash estable", () => {
  assert.deepEqual(hashOpaqueToken("same"), hashOpaqueToken("same"));
});
test("AC-S3.3/S3.4 verify", () => {
  const { plaintext, hash } = generateOpaqueToken();
  assert.equal(verifyOpaqueToken(plaintext, hash), true);
  assert.equal(verifyOpaqueToken(plaintext, Buffer.alloc(16)), false);
  assert.equal(verifyOpaqueToken("other", hash), false);
});
test("AC-S3.6 plaintext != hash", () => {
  const { plaintext, hash } = generateOpaqueToken();
  assert.notEqual(plaintext, hash.toString("base64url"));
});
test("AC-S3 wrong hash", () => {
  const { plaintext } = generateOpaqueToken();
  assert.equal(verifyOpaqueToken(plaintext, hashOpaqueToken("definitely-different-token-value!!")), false);
});
