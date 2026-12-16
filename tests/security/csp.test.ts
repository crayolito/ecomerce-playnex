import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { config, proxy } from "../../src/proxy.ts";
import {
  buildEnforceCsp,
  buildReportOnlyCsp,
  createNonce,
  CSP_ENFORCE_HEADER,
  CSP_REPORT_ONLY_HEADER,
  decideDocumentCsp,
  resolveCspMode,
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

test("CSP_MODE ausente, vacío o desconocido es report-only; off no emite; enforce no es el default", () => {
  assert.equal(resolveCspMode(undefined), "report-only");
  assert.equal(resolveCspMode(""), "report-only");
  assert.equal(resolveCspMode("force"), "report-only");
  assert.equal(resolveCspMode("off"), "off");
  assert.equal(resolveCspMode("enforce"), "enforce");

  const off = decideDocumentCsp({
    mode: "off",
    pathname: "/login",
    development: false,
    frameAncestors: "'none'",
  });
  assert.equal(off.header, null);
  assert.equal(off.nonce, null);
});

test("enforce: nonce de 16 bytes, único, strict-dynamic y style-src-attr; report-only no lleva nonce", () => {
  const nonce = "AAAAAAAAAAAAAAAAAAAAAA==";
  assert.equal(Buffer.from(createNonce(), "base64").length, 16);
  assert.notEqual(createNonce(), createNonce());
  const enforced = buildEnforceCsp({
    development: false,
    frameAncestors: "'none'",
    nonce,
  });
  assert.equal(enforced.name, CSP_ENFORCE_HEADER);
  assert.equal(
    enforced.value,
    `default-src 'self'; script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://challenges.cloudflare.com; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self'; connect-src 'self' https://challenges.cloudflare.com https://api.cloudinary.com; frame-src https://challenges.cloudflare.com; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; upgrade-insecure-requests; report-uri /api/csp-report`,
  );
  const dev = buildEnforceCsp({ development: true, frameAncestors: "'self'", nonce });
  assert.match(dev.value, /script-src 'self' 'nonce-AAAAAAAAAAAAAAAAAAAAAA==' 'strict-dynamic' 'unsafe-eval'/);
  assert.match(dev.value, /style-src 'self' 'unsafe-inline'/);
  assert.match(dev.value, /frame-ancestors 'self'/);
  assert.equal(PRODUCTION.value.includes("style-src-attr"), false);
  assert.equal(PRODUCTION.value.includes("'nonce-"), false);
});

test("el proxy en report-only no pone CSP en el request; enforce sí, y off no emite nada", () => {
  const previous = process.env.CSP_MODE;
  try {
    process.env.CSP_MODE = "report-only";
    const report = proxy(new NextRequest("http://localhost/login"));
    const expectedReport = buildReportOnlyCsp({
      development: process.env.NODE_ENV === "development",
      frameAncestors: "'none'",
    });
    assert.equal(report.headers.get(CSP_REPORT_ONLY_HEADER), expectedReport.value);
    assert.equal(report.headers.get(CSP_ENFORCE_HEADER), null);
    assert.equal(report.headers.get("x-middleware-request-content-security-policy"), null);
    assert.equal(report.headers.get("x-middleware-request-x-nonce"), null);

    process.env.CSP_MODE = "off";
    const off = proxy(new NextRequest("http://localhost/login"));
    assert.equal(off.headers.get(CSP_REPORT_ONLY_HEADER), null);
    assert.equal(off.headers.get(CSP_ENFORCE_HEADER), null);

    process.env.CSP_MODE = "enforce";
    const first = proxy(new NextRequest("http://localhost/login"));
    const second = proxy(new NextRequest("http://localhost/admin-preview/abc"));
    const firstNonce = first.headers.get("x-middleware-request-x-nonce");
    const secondNonce = second.headers.get("x-middleware-request-x-nonce");
    assert.equal(Buffer.from(firstNonce ?? "", "base64").length, 16);
    assert.notEqual(firstNonce, secondNonce);
    assert.equal(first.headers.get(CSP_REPORT_ONLY_HEADER), null);
    assert.equal(
      (first.headers.get(CSP_ENFORCE_HEADER) ?? "").includes(`'nonce-${firstNonce}'`),
      true,
    );
    assert.match(first.headers.get(CSP_ENFORCE_HEADER) ?? "", /'strict-dynamic'/);
    assert.equal(
      first.headers.get("x-middleware-request-content-security-policy"),
      first.headers.get(CSP_ENFORCE_HEADER),
    );
    assert.match(second.headers.get(CSP_ENFORCE_HEADER) ?? "", /frame-ancestors 'self'/);
    assert.equal((first.headers.get(CSP_ENFORCE_HEADER) ?? "").includes(secondNonce ?? "missing"), false);
  } finally {
    if (previous === undefined) delete process.env.CSP_MODE;
    else process.env.CSP_MODE = previous;
  }
});
