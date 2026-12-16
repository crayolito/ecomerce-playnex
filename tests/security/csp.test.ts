import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { config, proxy } from "../../src/proxy.ts";
import {
  buildReportOnlyCsp,
  CSP_ENFORCE_HEADER,
  CSP_REPORT_ONLY_HEADER,
  shouldEmitCsp,
} from "../../src/lib/security/csp.ts";

const PRODUCTION = buildReportOnlyCsp({ development: false, frameAncestors: "'none'" });

test("report-only de producción: directivas exactas y un solo nombre de header", () => {
  assert.equal(PRODUCTION.name, CSP_REPORT_ONLY_HEADER);
  assert.equal(
    PRODUCTION.value,
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self'; connect-src 'self' https://challenges.cloudflare.com https://api.cloudinary.com; frame-src https://challenges.cloudflare.com; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; upgrade-insecure-requests; report-uri /api/csp-report",
  );
  assert.equal(PRODUCTION.value.includes("'nonce-"), false);
});

test("desarrollo agrega unsafe-eval y la preview usa frame-ancestors self", () => {
  const dev = buildReportOnlyCsp({ development: true, frameAncestors: "'none'" });
  assert.match(dev.value, /script-src 'self' 'unsafe-inline' 'unsafe-eval' https:\/\/challenges\.cloudflare\.com/);
  const preview = buildReportOnlyCsp({ development: false, frameAncestors: "'self'" });
  assert.match(preview.value, /frame-ancestors 'self'/);
  assert.equal(preview.value.includes("frame-ancestors 'none'"), false);
});

test("el proxy emite una sola CSP report-only en HTML y ninguna en la API", () => {
  const expected = buildReportOnlyCsp({
    development: process.env.NODE_ENV === "development",
    frameAncestors: "'none'",
  });
  for (const path of ["/", "/login", "/pedido/abc", "/admin", "/catalogo"]) {
    const response = proxy(new NextRequest(`http://localhost${path}`));
    assert.equal(response.headers.get(CSP_REPORT_ONLY_HEADER), expected.value, path);
    assert.equal(response.headers.get(CSP_ENFORCE_HEADER), null, path);
  }
  const api = proxy(new NextRequest("http://localhost/api/orders"));
  assert.equal(api.headers.get(CSP_REPORT_ONLY_HEADER), null);
  assert.equal(api.headers.get(CSP_ENFORCE_HEADER), null);
  assert.equal(shouldEmitCsp("/api/csp-report"), false);
  assert.equal(shouldEmitCsp("/pedido"), true);
});

test("el matcher de observabilidad sigue excluyendo estáticos; la CSP no lo angosta", () => {
  assert.deepEqual(config.matcher, [
    "/((?!_next/static|_next/image|favicon\\.ico|.*\\.[\\w]+$).*)",
  ]);
});

test("la puerta admin también lleva la CSP report-only y no el header de enforce", () => {
  const previous = process.env.ADMIN_GATE_SECRET;
  process.env.ADMIN_GATE_SECRET = "csp-test-secret";
  try {
    const ok = proxy(new NextRequest("http://localhost/_admin-gate/csp-test-secret"));
    const missing = proxy(new NextRequest("http://localhost/_admin-gate/no"));
    const expected = buildReportOnlyCsp({
      development: process.env.NODE_ENV === "development",
      frameAncestors: "'none'",
    });
    for (const response of [ok, missing]) {
      assert.equal(response.headers.get(CSP_REPORT_ONLY_HEADER), expected.value);
      assert.equal(response.headers.get(CSP_ENFORCE_HEADER), null);
    }
    assert.equal(ok.headers.get("cache-control"), "no-store");
  } finally {
    if (previous === undefined) delete process.env.ADMIN_GATE_SECRET;
    else process.env.ADMIN_GATE_SECRET = previous;
  }
});
