/**
 * AC-OBS-10 — `onRequestError` de `src/instrumentation.ts`: una línea JSON
 * plana por error capturado, IDs validados/generados, path sin query, error
 * redactado y sin efectos de red/BD/migraciones.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { onRequestError } from "../../src/instrumentation.ts";
import { MAX_FIELD } from "../../src/lib/log/app-log.ts";

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const CORRELATION_ID = "abcdef01-2345-4789-abcd-ef0123456789";
const REQUEST_ID = "0f8fad5b-d9cb-469f-a165-70867728950e";

const CONTEXT = {
  routerKind: "App Router",
  routePath: "/api/orders/[token]",
  routeType: "route",
} as const;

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

test("AC-OBS-10: emite una línea request.error con IDs entrantes y path sin query", () => {
  const lines = captureConsole(() => {
    onRequestError(
      new Error("render boom"),
      {
        path: "/api/orders/abc?token=secreto-query&email=pii@example.test",
        method: "GET",
        headers: {
          "x-correlation-id": CORRELATION_ID,
          "x-request-id": REQUEST_ID,
          cookie: "sid=secreto-cookie",
          authorization: "Bearer secreto-auth",
        },
      },
      CONTEXT,
    );
  });
  assert.equal(lines.length, 1);
  const raw = lines[0]!;
  const line = JSON.parse(raw) as Record<string, unknown>;
  assert.deepEqual(Object.keys(line).sort(), [
    "correlationId",
    "error",
    "event",
    "level",
    "method",
    "path",
    "requestId",
    "routePath",
    "routeType",
    "routerKind",
    "ts",
  ]);
  assert.equal(line.level, "error");
  assert.equal(line.event, "request.error");
  assert.equal(line.correlationId, CORRELATION_ID);
  assert.equal(line.requestId, REQUEST_ID);
  assert.equal(line.path, "/api/orders/abc");
  assert.equal(line.method, "GET");
  assert.equal(line.routePath, "/api/orders/[token]");
  assert.equal(line.routeType, "route");
  assert.equal(line.routerKind, "App Router");
  assert.match(String(line.error), /render boom/);
  for (const sentinel of ["secreto-query", "pii@example.test", "secreto-cookie", "secreto-auth"]) {
    assert.equal(raw.includes(sentinel), false, sentinel);
  }
  for (const value of Object.values(line)) {
    assert.notEqual(typeof value, "object");
  }
});

test("AC-OBS-10: sin correlationId/invalid genera UUID; header con mayúsculas se reconoce", () => {
  const missing = captureConsole(() => {
    onRequestError(new Error("x"), { path: "/admin", method: "GET", headers: {} }, CONTEXT);
  });
  const missingLine = JSON.parse(missing[0]!) as Record<string, unknown>;
  assert.match(String(missingLine.correlationId), UUID_V4_RE);
  assert.match(String(missingLine.requestId), UUID_V4_RE);

  const invalid = captureConsole(() => {
    onRequestError(
      new Error("x"),
      { path: "/admin", method: "GET", headers: { "x-correlation-id": "bad value" } },
      CONTEXT,
    );
  });
  const invalidLine = JSON.parse(invalid[0]!) as Record<string, unknown>;
  assert.match(String(invalidLine.correlationId), UUID_V4_RE);
  assert.notEqual(invalidLine.correlationId, "bad value");

  const mixedCase = captureConsole(() => {
    onRequestError(
      new Error("x"),
      { path: "/admin", method: "GET", headers: { "X-Correlation-Id": [CORRELATION_ID] } },
      CONTEXT,
    );
  });
  const mixedLine = JSON.parse(mixedCase[0]!) as Record<string, unknown>;
  assert.equal(mixedLine.correlationId, CORRELATION_ID);
});

test("AC-OBS-10: DSN redactado, mensaje largo recortado y consola caída no lanza", () => {
  const lines = captureConsole(() => {
    onRequestError(
      new Error(
        `db postgres://user:sup3rsecret@db.internal:5432/playnex ${"x".repeat(500)}`,
      ),
      { path: "/api/orders", method: "POST", headers: {} },
      CONTEXT,
    );
  });
  assert.equal(lines.length, 1);
  assert.equal(lines[0]!.includes("sup3rsecret"), false);
  const line = JSON.parse(lines[0]!) as Record<string, unknown>;
  assert.equal(String(line.error).length <= MAX_FIELD, true);
  assert.match(String(line.error), /postgres:\/\/\*\*\*@db\.internal/);

  const originalError = console.error;
  console.error = (() => {
    throw new Error("consola caida");
  }) as typeof console.error;
  try {
    assert.doesNotThrow(() => {
      onRequestError(new Error("x"), { path: "/", method: "GET", headers: {} }, CONTEXT);
    });
  } finally {
    console.error = originalError;
  }
});

test("AC-OBS-10: instrumentation no registra migraciones ni efectos de red/BD", () => {
  const source = readFileSync(
    new URL("../../src/instrumentation.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /migrat|dbmate|from\s+["']pg["']|fetch\s*\(/i);
  assert.match(source, /export function onRequestError/);
  assert.doesNotMatch(source, /export function register/);
});
