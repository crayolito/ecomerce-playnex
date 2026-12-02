import assert from "node:assert/strict";
import { test } from "node:test";
import { RATE_LIMITED } from "../../src/lib/errors/codes.ts";
import { newCorrelationId } from "../../src/lib/errors/correlation.ts";
import { toProblemResponse } from "../../src/lib/errors/problem.ts";
import {
  checkLoginRateLimits, checkRateLimit, loginAccountKey, loginIpKey, resetRateLimit, type Clock,
} from "../../src/lib/rate-limit/memory-rate-limit.ts";

test("AC-S6.5 under/over", () => {
  resetRateLimit();
  const clock: Clock = { now: () => new Date("2026-12-02T12:00:00.000Z") };
  for (let i = 0; i < 3; i++) assert.equal(checkRateLimit({ key: "b", limit: 3, windowMs: 60000, clock }).allowed, true);
  assert.equal(checkRateLimit({ key: "b", limit: 3, windowMs: 60000, clock }).allowed, false);
});
test("AC-S6.3/S6.4 login + Retry-After", async () => {
  resetRateLimit();
  const clock: Clock = { now: () => new Date("2026-12-02T12:00:00.000Z") };
  for (let i = 0; i < 5; i++) assert.equal(checkLoginRateLimits({ ip: "1.1.1.1", emailNormalized: "a@b.co", clock }).allowed, true);
  const blocked = checkLoginRateLimits({ ip: "1.1.1.1", emailNormalized: "a@b.co", clock });
  assert.equal(blocked.allowed, false);
  if (!blocked.allowed) {
    const res = toProblemResponse({ code: RATE_LIMITED, correlationId: newCorrelationId(), retryAfterSec: blocked.retryAfterSec });
    assert.equal(res.status, 429);
    assert.ok(res.headers.get("Retry-After"));
  }
  assert.equal(loginIpKey("x"), "login:ip:x");
  assert.equal(loginAccountKey("e"), "login:account:e");
});
test("AC-S6.5 clock window", () => {
  resetRateLimit();
  let t = Date.parse("2026-12-02T12:00:00.000Z");
  const clock: Clock = { now: () => new Date(t) };
  assert.equal(checkRateLimit({ key: "w", limit: 1, windowMs: 1000, clock }).allowed, true);
  assert.equal(checkRateLimit({ key: "w", limit: 1, windowMs: 1000, clock }).allowed, false);
  t += 1001;
  assert.equal(checkRateLimit({ key: "w", limit: 1, windowMs: 1000, clock }).allowed, true);
});
