/**
 * AC-OBS-01/02/04 — correlación entrante/saliente y `requestId` (D2/D3/D4).
 * Se ejercita el `proxy` real de Next y los helpers puros, sin red.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { NextRequest } from "next/server";
import {
  CORRELATION_HEADER,
  REQUEST_ID_HEADER,
  isValidCorrelationId,
  newCorrelationId,
  newRequestId,
  requestIdsFromRequest,
  resolveCorrelationId,
  resolveRequestIdsFromHeaders,
} from "../../src/lib/errors/correlation.ts";
import { getCurrentRequestIds } from "../../src/lib/log/request-ids.ts";
import { proxy } from "../../src/proxy.ts";
import {
  buildReportOnlyCsp,
  CSP_ENFORCE_HEADER,
  CSP_REPORT_ONLY_HEADER,
} from "../../src/lib/security/csp.ts";
import { DEFAULT_REFERRER_POLICY } from "../../src/lib/security/security-headers.ts";

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const VALID_CORRELATION = "abcdef01-2345-4789-abcd-ef0123456789";
const CONTEXT_KEY = "__PLAYNEX_HEADERS_CONTEXT__";

function isUuidV4(value: string | null): boolean {
  return typeof value === "string" && UUID_V4_RE.test(value);
}

function runProxy(path: string, headers: Record<string, string> = {}) {
  return proxy(
    new NextRequest(new URL(`http://localhost${path}`), {
      headers: new Headers(headers),
    }),
  );
}

test("D3: allowlist del correlationId entrante", () => {
  for (const valid of ["abcd1234", "a".repeat(128), "trace.abc_123:xy-Z", VALID_CORRELATION]) {
    assert.equal(isValidCorrelationId(valid), true, valid);
  }
  for (const invalid of [
    null,
    undefined,
    "",
    "short",
    "a".repeat(129),
    "has space",
    "line\nbreak",
    "a\r\nb",
    "a/b",
    '"quote"',
    "semi;colon",
    `${"a".repeat(127)}!`,
  ]) {
    assert.equal(isValidCorrelationId(invalid), false, String(invalid));
  }
});

test("resolveCorrelationId: preserva válido, genera UUID si falta o es inválido", () => {
  assert.equal(resolveCorrelationId(VALID_CORRELATION), VALID_CORRELATION);
  for (const invalid of [null, undefined, "", "short", "bad value", "x".repeat(200)]) {
    const generated = resolveCorrelationId(invalid);
    assert.match(generated, UUID_V4_RE);
    assert.notEqual(generated, invalid);
  }
  assert.match(newCorrelationId(), UUID_V4_RE);
  assert.match(newRequestId(), UUID_V4_RE);
  assert.notEqual(newCorrelationId(), newCorrelationId());
  assert.notEqual(newRequestId(), newRequestId());
});

test("AC-OBS-04: resolución desde Headers y desde Request con la misma validación", () => {
  const fromMap = resolveRequestIdsFromHeaders((name) =>
    name === CORRELATION_HEADER
      ? VALID_CORRELATION
      : name === REQUEST_ID_HEADER
        ? "proxy-request-id-1234"
        : null,
  );
  assert.deepEqual(fromMap, {
    correlationId: VALID_CORRELATION,
    requestId: "proxy-request-id-1234",
  });

  const invalid = resolveRequestIdsFromHeaders((name) =>
    name === CORRELATION_HEADER ? "bad value" : name === REQUEST_ID_HEADER ? "x" : null,
  );
  assert.match(invalid.correlationId, UUID_V4_RE);
  assert.match(invalid.requestId, UUID_V4_RE);

  const fromRequest = requestIdsFromRequest(
    new Request("http://localhost/x", {
      headers: { [CORRELATION_HEADER]: VALID_CORRELATION },
    }),
  );
  assert.equal(fromRequest.correlationId, VALID_CORRELATION);
  assert.match(fromRequest.requestId, UUID_V4_RE);

  const emptyRequest = requestIdsFromRequest(new Request("http://localhost/x"));
  assert.match(emptyRequest.correlationId, UUID_V4_RE);
  assert.match(emptyRequest.requestId, UUID_V4_RE);
});

test("AC-OBS-04: helper server-only lee headers() de next/headers", async () => {
  Reflect.set(globalThis, CONTEXT_KEY, {
    cookies: null,
    headers: new Headers({
      [CORRELATION_HEADER]: VALID_CORRELATION,
      [REQUEST_ID_HEADER]: "rsc-request-id-1234",
    }),
  });
  try {
    assert.deepEqual(await getCurrentRequestIds(), {
      correlationId: VALID_CORRELATION,
      requestId: "rsc-request-id-1234",
    });
  } finally {
    Reflect.deleteProperty(globalThis, CONTEXT_KEY);
  }

  Reflect.set(globalThis, CONTEXT_KEY, {
    cookies: null,
    headers: new Headers({ [CORRELATION_HEADER]: "bad value" }),
  });
  try {
    const ids = await getCurrentRequestIds();
    assert.match(ids.correlationId, UUID_V4_RE);
    assert.match(ids.requestId, UUID_V4_RE);
  } finally {
    Reflect.deleteProperty(globalThis, CONTEXT_KEY);
  }
});

test("AC-OBS-01: proxy en páginas y API devuelve y propaga los IDs", () => {
  for (const path of ["/", "/login", "/catalogo/steam-10", "/api/orders", "/api/health"]) {
    const response = runProxy(path);
    const correlationId = response.headers.get(CORRELATION_HEADER);
    const requestId = response.headers.get(REQUEST_ID_HEADER);
    assert.ok(isUuidV4(correlationId), `${path} correlationId`);
    assert.ok(isUuidV4(requestId), `${path} requestId`);
    assert.equal(response.headers.get(`x-middleware-request-${CORRELATION_HEADER}`), correlationId);
    assert.equal(response.headers.get(`x-middleware-request-${REQUEST_ID_HEADER}`), requestId);
  }
});

test("AC-OBS-01: correlationId entrante válido se preserva idéntico", () => {
  for (const path of ["/", "/api/orders"]) {
    const response = runProxy(path, { [CORRELATION_HEADER]: VALID_CORRELATION });
    assert.equal(response.headers.get(CORRELATION_HEADER), VALID_CORRELATION);
    assert.equal(
      response.headers.get(`x-middleware-request-${CORRELATION_HEADER}`),
      VALID_CORRELATION,
    );
  }
});

test("AC-OBS-01: correlationId entrante inválido se descarta y no se ecoa", () => {
  for (const invalid of ["short", "bad value", "a".repeat(129), "trace/1:2:3"]) {
    const response = runProxy("/api/orders", { [CORRELATION_HEADER]: invalid });
    const correlationId = response.headers.get(CORRELATION_HEADER);
    assert.ok(isUuidV4(correlationId), invalid);
    assert.notEqual(correlationId, invalid);
    assert.equal(
      response.headers.get(`x-middleware-request-${CORRELATION_HEADER}`),
      correlationId,
    );
  }
});

test("AC-OBS-02: requestId único por request e ignora x-request-id entrante", () => {
  const first = runProxy("/api/orders", { [CORRELATION_HEADER]: VALID_CORRELATION });
  const second = runProxy("/api/orders", { [CORRELATION_HEADER]: VALID_CORRELATION });
  const firstRequestId = first.headers.get(REQUEST_ID_HEADER);
  const secondRequestId = second.headers.get(REQUEST_ID_HEADER);
  assert.ok(isUuidV4(firstRequestId));
  assert.ok(isUuidV4(secondRequestId));
  assert.notEqual(firstRequestId, secondRequestId);

  const sentinel = "client-supplied-request-id";
  const ignored = runProxy("/api/orders", { [REQUEST_ID_HEADER]: sentinel });
  assert.notEqual(ignored.headers.get(REQUEST_ID_HEADER), sentinel);
  assert.ok(isUuidV4(ignored.headers.get(REQUEST_ID_HEADER)));
  assert.notEqual(
    ignored.headers.get(`x-middleware-request-${REQUEST_ID_HEADER}`),
    sentinel,
  );
});

test("AC-OBS-05: los headers de privacidad se mantienen junto a la correlación", () => {
  const preview = runProxy("/admin-preview/abc");
  assert.equal(preview.headers.get("Cache-Control"), "no-store");
  assert.equal(preview.headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(preview.headers.get("X-Robots-Tag"), "noindex");
  const previewCsp = buildReportOnlyCsp({
    development: process.env.NODE_ENV === "development",
    frameAncestors: "'self'",
  });
  assert.equal(preview.headers.get(CSP_REPORT_ONLY_HEADER), previewCsp.value);
  assert.equal(preview.headers.get(CSP_ENFORCE_HEADER), null);
  assert.match(preview.headers.get(CORRELATION_HEADER) ?? "", UUID_V4_RE);

  const pedido = runProxy("/pedido/abc");
  assert.equal(pedido.headers.get("Cache-Control"), "no-store");
  assert.equal(pedido.headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(pedido.headers.get("X-Robots-Tag"), "noindex");

  const libre = runProxy("/login");
  assert.equal(libre.headers.get("Cache-Control"), null);
  assert.equal(libre.headers.get("Referrer-Policy"), DEFAULT_REFERRER_POLICY);
  assert.equal(libre.headers.get("X-Robots-Tag"), null);
  assert.match(libre.headers.get(CORRELATION_HEADER) ?? "", UUID_V4_RE);
});

test("Edge Runtime: correlation e instrumentation no importan node:crypto", () => {
  for (const file of [
    "src/lib/errors/correlation.ts",
    "src/instrumentation.ts",
  ]) {
    const src = readFileSync(file, "utf8");
    assert.doesNotMatch(src, /from\s+["']node:crypto["']/, file);
    assert.doesNotMatch(src, /from\s+["']crypto["']/, file);
  }
  const correlation = readFileSync("src/lib/errors/correlation.ts", "utf8");
  assert.match(correlation, /globalThis\.crypto\.randomUUID\(\)/);
  assert.equal(typeof globalThis.crypto?.randomUUID, "function");
});
