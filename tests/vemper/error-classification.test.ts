import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BACKOFF_BASE_MS,
  backoffDelayMs,
  classifyStatus,
  describeFailure,
  isRetryable,
  parseRetryAfterMs,
  timeoutFailure,
  type ProviderFailure,
  type ProviderFailureKind,
} from "../../src/features/vemper/domain/error-classification.ts";

function failureWith(kind: ProviderFailureKind): ProviderFailure {
  return { ok: false, kind, status: null, detail: null, retryAfterMs: null };
}

test("classifyStatus: 2xx no es fallo", () => {
  for (const status of [200, 201, 204, 299]) {
    assert.equal(classifyStatus(status), null);
  }
});

test("classifyStatus: fuera de 2xx no es éxito", () => {
  assert.equal(classifyStatus(199)?.kind, "business");
  assert.equal(classifyStatus(300)?.kind, "business");
});

test("classifyStatus: 400 es negocio uniforme y conserva el detail", () => {
  const failure = classifyStatus(400, { detail: "saldo insuficiente" });
  assert.equal(failure?.kind, "business");
  assert.equal(failure?.status, 400);
  assert.equal(failure?.detail, "saldo insuficiente");
  assert.equal(failure?.retryAfterMs, null);
  assert.equal(isRetryable(failure!), false);
});

test("classifyStatus: 400 sin detail → detail null", () => {
  const failure = classifyStatus(400);
  assert.equal(failure?.detail, null);
  assert.equal(failure?.retryAfterMs, null);
});

test("classifyStatus: 401/403 sin reintento y sin detail", () => {
  for (const status of [401, 403]) {
    const failure = classifyStatus(status, { detail: "clave inválida" });
    assert.equal(failure?.kind, "config");
    assert.equal(failure?.status, status);
    assert.equal(failure?.detail, null);
    assert.equal(isRetryable(failure!), false);
  }
});

test("classifyStatus: 429 respeta Retry-After y se reintenta", () => {
  const failure = classifyStatus(429, { retryAfterMs: 2500 });
  assert.equal(failure?.kind, "rate_limited");
  assert.equal(failure?.status, 429);
  assert.equal(failure?.detail, null);
  assert.equal(failure?.retryAfterMs, 2500);
  assert.equal(isRetryable(failure!), true);
  assert.equal(classifyStatus(429)?.retryAfterMs, null);
  assert.equal(classifyStatus(429, { retryAfterMs: 0 })?.retryAfterMs, 0);
});

test("classifyStatus: 5xx es transitorio desde 500", () => {
  for (const status of [500, 503, 599]) {
    const failure = classifyStatus(status);
    assert.equal(failure?.kind, "transient");
    assert.equal(failure?.status, status);
    assert.equal(failure?.detail, null);
    assert.equal(isRetryable(failure!), true);
  }
  assert.equal(classifyStatus(499)?.kind, "business");
});

test("classifyStatus: 4xx restantes son negocio", () => {
  for (const status of [404, 409, 422]) {
    assert.equal(classifyStatus(status)?.kind, "business");
  }
});

test("isRetryable: sólo rate_limited, transient y timeout", () => {
  assert.equal(isRetryable(failureWith("rate_limited")), true);
  assert.equal(isRetryable(failureWith("transient")), true);
  assert.equal(isRetryable(failureWith("timeout")), true);
  assert.equal(isRetryable(failureWith("business")), false);
  assert.equal(isRetryable(failureWith("config")), false);
});

test("todo fallo trae ok:false (un 2xx nunca se clasifica)", () => {
  for (const status of [400, 401, 403, 429, 500]) {
    assert.equal(classifyStatus(status)?.ok, false);
  }
  assert.equal(timeoutFailure().ok, false);
});

test("timeoutFailure: objeto completo", () => {
  assert.deepEqual(timeoutFailure(), {
    ok: false,
    kind: "timeout",
    status: null,
    detail: null,
    retryAfterMs: null,
  });
});

test("parseRetryAfterMs: segundos y fecha HTTP", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  assert.equal(parseRetryAfterMs("2", now), 2000);
  assert.equal(parseRetryAfterMs(" 2 ", now), 2000);
  assert.equal(parseRetryAfterMs("0.0", now), 0);
  assert.equal(parseRetryAfterMs("Thu, 10 Dec 2026 12:00:05 GMT", now), 5000);
  assert.equal(parseRetryAfterMs("basura", now), null);
  assert.equal(parseRetryAfterMs("-1000000", now), null);
  assert.equal(parseRetryAfterMs("", now), null);
  assert.equal(parseRetryAfterMs(null, now), null);
});

test("backoffDelayMs: 250 ms → 1 s → 4 s con jitter ±20%", () => {
  assert.equal(backoffDelayMs(1, () => 0.5), 250);
  assert.equal(backoffDelayMs(2, () => 0.5), 1000);
  assert.equal(backoffDelayMs(3, () => 0.5), 4000);
  assert.equal(backoffDelayMs(1, () => 0), 200);
  assert.equal(backoffDelayMs(1, () => 1), 300);
  assert.equal(backoffDelayMs(0, () => 0.5), BACKOFF_BASE_MS);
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
