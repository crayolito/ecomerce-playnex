import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BACKOFF_BASE_MS,
  backoffDelayMs,
  classifyStatus,
  describeFailure,
  isRetryable,
  parseRetryAfterMs,
} from "../../src/features/vemper/domain/error-classification.ts";

test("classifyStatus: 2xx no es fallo", () => {
  assert.equal(classifyStatus(200), null);
  assert.equal(classifyStatus(201), null);
  assert.equal(classifyStatus(299), null);
});

test("classifyStatus: 400 es negocio uniforme y conserva el detail", () => {
  const failure = classifyStatus(400, { detail: "saldo insuficiente" });
  assert.equal(failure?.kind, "business");
  assert.equal(failure?.status, 400);
  assert.equal(failure?.detail, "saldo insuficiente");
  assert.equal(isRetryable(failure!), false);
});

test("classifyStatus: 401/403 sin reintento y sin detail", () => {
  for (const status of [401, 403]) {
    const failure = classifyStatus(status, { detail: "clave inválida" });
    assert.equal(failure?.kind, "config");
    assert.equal(failure?.detail, null);
    assert.equal(isRetryable(failure!), false);
  }
});

test("classifyStatus: 429 respeta Retry-After y se reintenta", () => {
  const failure = classifyStatus(429, { retryAfterMs: 2500 });
  assert.equal(failure?.kind, "rate_limited");
  assert.equal(failure?.retryAfterMs, 2500);
  assert.equal(isRetryable(failure!), true);
});

test("classifyStatus: 5xx es transitorio", () => {
  const failure = classifyStatus(503);
  assert.equal(failure?.kind, "transient");
  assert.equal(isRetryable(failure!), true);
});

test("classifyStatus: 4xx restantes son negocio", () => {
  assert.equal(classifyStatus(409)?.kind, "business");
  assert.equal(classifyStatus(422)?.kind, "business");
});

test("parseRetryAfterMs: segundos y fecha HTTP", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  assert.equal(parseRetryAfterMs("2", now), 2000);
  assert.equal(parseRetryAfterMs("0", now), 0);
  assert.equal(parseRetryAfterMs("Thu, 10 Dec 2026 12:00:05 GMT", now), 5000);
  assert.equal(parseRetryAfterMs("basura", now), null);
  assert.equal(parseRetryAfterMs(null, now), null);
});

test("backoffDelayMs: crece y queda dentro del jitter ±20%", () => {
  assert.equal(backoffDelayMs(1, () => 0.5), BACKOFF_BASE_MS);
  assert.equal(backoffDelayMs(2, () => 0.5), BACKOFF_BASE_MS * 4);
  assert.equal(backoffDelayMs(3, () => 0.5), BACKOFF_BASE_MS * 16);
  assert.ok(backoffDelayMs(1, () => 0) >= Math.floor(BACKOFF_BASE_MS * 0.8));
  assert.ok(backoffDelayMs(1, () => 1) <= Math.ceil(BACKOFF_BASE_MS * 1.2));
});

test("describeFailure: nunca expone el detail", () => {
  assert.equal(
    describeFailure({ ok: false, kind: "business", status: 400, detail: "PII", retryAfterMs: null }),
    "business:400",
  );
  assert.equal(
    describeFailure({ ok: false, kind: "timeout", status: null, detail: null, retryAfterMs: null }),
    "timeout",
  );
});
