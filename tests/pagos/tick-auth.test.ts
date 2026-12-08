/**
 * U6 — CRON_SECRET timing-safe auth (sin BD; contrato HTTP del handler).
 */
import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import { test } from "node:test";

function secretsEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

test("CRON_SECRET: igual → true; distinto/largo distinto → false", () => {
  assert.equal(secretsEqual("abc", "abc"), true);
  assert.equal(secretsEqual("abc", "abd"), false);
  assert.equal(secretsEqual("abc", "ab"), false);
  assert.equal(secretsEqual("", "x"), false);
});
