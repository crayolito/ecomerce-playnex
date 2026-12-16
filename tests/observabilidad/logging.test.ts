/**
 * AC-OBS-07/08/09 — log JSON plano, resiliencia de `logEvent`, redacción/recorte
 * de `describeError` y cero PII/secretos en la línea de error de request.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { describeError, logEvent, MAX_FIELD } from "../../src/lib/log/app-log.ts";
import { logRequestError } from "../../src/lib/log/request-log.ts";
import {
  CORRELATION_HEADER,
  REQUEST_ID_HEADER,
} from "../../src/lib/errors/correlation.ts";

function captureConsole(fn: () => void): string[] {
  const lines: string[] = [];
  const originalError = console.error;
  const originalWarn = console.warn;
  const originalLog = console.log;
  const record = (...args: unknown[]) => {
    lines.push(args.map((arg) => String(arg)).join(" "));
  };
  console.error = record;
  console.warn = record;
  console.log = record;
  try {
    fn();
  } finally {
    console.error = originalError;
    console.warn = originalWarn;
    console.log = originalLog;
  }
  return lines;
}

test("AC-OBS-07/08: logEvent emite una línea JSON con campos planos y sin undefined", () => {
  const lines = captureConsole(() => {
    logEvent("error", "orders.create.failed", {
      correlationId: "abcdef01-2345-4789-abcd-ef0123456789",
      requestId: "0f8fad5b-d9cb-469f-a165-70867728950e",
      route: "/api/orders",
      method: "POST",
      status: 500,
      error: "Error: boom",
      extra: undefined,
    });
  });
  assert.equal(lines.length, 1);
  const line = JSON.parse(lines[0]!) as Record<string, unknown>;
  assert.equal(line.level, "error");
  assert.equal(line.event, "orders.create.failed");
  assert.equal(typeof line.ts, "string");
  assert.equal(line.correlationId, "abcdef01-2345-4789-abcd-ef0123456789");
  assert.equal(line.requestId, "0f8fad5b-d9cb-469f-a165-70867728950e");
  assert.equal(line.route, "/api/orders");
  assert.equal(line.method, "POST");
  assert.equal(line.status, 500);
  assert.equal(line.error, "Error: boom");
  assert.equal("extra" in line, false);
  for (const value of Object.values(line)) {
    assert.notEqual(typeof value, "object");
  }
});

test("AC-OBS-08: describeError redacta DSN y recorta a 300 caracteres", () => {
  const dsn = "postgres://admin:sup3rsecret@db.internal:5432/playnex";
  const redacted = describeError(new Error(`connect failed ${dsn}`));
  assert.match(redacted, /postgres:\/\/\*\*\*@db\.internal:5432\/playnex/);
  assert.doesNotMatch(redacted, /admin|sup3rsecret/);
  assert.equal(describeError("x".repeat(600)).length, MAX_FIELD);
  assert.equal(MAX_FIELD, 300);

  const lines = captureConsole(() => {
    logEvent("error", "db.failed", { error: describeError(new Error(dsn)) });
  });
  assert.equal(lines.length, 1);
  assert.equal(lines[0]!.includes("sup3rsecret"), false);
});

test("AC-OBS-08: logEvent no propaga fallos de consola ni de serialización", () => {
  const originalError = console.error;
  console.error = (() => {
    throw new Error("console caida");
  }) as typeof console.error;
  try {
    assert.doesNotThrow(() => {
      logEvent("error", "console.throws", { correlationId: "abcdef01" });
    });
  } finally {
    console.error = originalError;
  }

  const fields: Record<string, string> = {};
  Object.defineProperty(fields, "explosive", {
    enumerable: true,
    get() {
      throw new Error("getter roto");
    },
  });
  const lines = captureConsole(() => {
    assert.doesNotThrow(() => {
      logEvent("error", "serialization.throws", fields);
    });
  });
  assert.equal(lines.length, 0);
});

test("AC-OBS-09: logRequestError solo escribe la allowlist y ninguna PII/ secreto", () => {
  const bodySentinel = "body-secret-sentinel";
  const querySentinel = "query-secret-sentinel";
  const cookieSentinel = "session-cookie-sentinel";
  const authSentinel = "Bearer auth-secret-sentinel";
  const emailSentinel = "pii-sentinel@example.test";
  const apiKeySentinel = "api-key-secret-sentinel";
  const secretKeySentinel = "x-secret-key-sentinel";
  const dsnPassword = "dsn-pass-sentinel";
  const correlationId = "abcdef01-2345-4789-abcd-ef0123456789";
  const requestId = "0f8fad5b-d9cb-469f-a165-70867728950e";

  const request = new Request(
    `https://shop.example/api/orders/abc?token=${querySentinel}`,
    {
      method: "POST",
      headers: {
        [CORRELATION_HEADER]: correlationId,
        [REQUEST_ID_HEADER]: requestId,
        cookie: `sid=${cookieSentinel}`,
        authorization: authSentinel,
        "x-api-key": apiKeySentinel,
        "x-secret-key": secretKeySentinel,
        "content-type": "application/json",
      },
      body: JSON.stringify({ email: emailSentinel, note: bodySentinel }),
    },
  );

  const lines = captureConsole(() => {
    logRequestError({
      event: "orders.create.failed",
      request,
      route: "/api/orders",
      error: new Error(
        `fallo interno postgres://user:${dsnPassword}@db.internal:5432/playnex`,
      ),
    });
  });
  assert.equal(lines.length, 1);
  const raw = lines[0]!;
  for (const sentinel of [
    bodySentinel,
    querySentinel,
    cookieSentinel,
    authSentinel,
    emailSentinel,
    apiKeySentinel,
    secretKeySentinel,
    dsnPassword,
  ]) {
    assert.equal(raw.includes(sentinel), false, `no debe aparecer ${sentinel}`);
  }
  const line = JSON.parse(raw) as Record<string, unknown>;
  assert.deepEqual(Object.keys(line).sort(), [
    "correlationId",
    "error",
    "event",
    "level",
    "method",
    "requestId",
    "route",
    "status",
    "ts",
  ]);
  assert.equal(line.correlationId, correlationId);
  assert.equal(line.requestId, requestId);
  assert.equal(line.route, "/api/orders");
  assert.equal(line.method, "POST");
  assert.equal(line.status, 500);
  assert.match(String(line.error), /postgres:\/\/\*\*\*@db\.internal/);
  for (const value of Object.values(line)) {
    assert.notEqual(typeof value, "object");
  }
});
