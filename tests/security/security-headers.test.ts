import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { proxy } from "../../src/proxy.ts";
import {
  DEFAULT_REFERRER_POLICY,
  HSTS_HEADER,
  HSTS_VALUE,
  NOSNIFF_HEADER,
  NOSNIFF_VALUE,
  PERMISSIONS_POLICY_HEADER,
  PERMISSIONS_POLICY_VALUE,
  SENSITIVE_REFERRER_POLICY,
  staticSecurityHeaders,
} from "../../src/lib/security/security-headers.ts";

test("HSTS solo en producción, un día, sin includeSubDomains ni preload", () => {
  const prod = staticSecurityHeaders(true);
  const dev = staticSecurityHeaders(false);
  assert.deepEqual(
    prod.find((header) => header.key === HSTS_HEADER),
    { key: HSTS_HEADER, value: HSTS_VALUE },
  );
  assert.equal(HSTS_VALUE.includes("includeSubDomains"), false);
  assert.equal(HSTS_VALUE.includes("preload"), false);
  assert.equal(dev.some((header) => header.key === HSTS_HEADER), false);
});

test("nosniff y Permissions-Policy van siempre; no hay frame, referrer ni CSP estáticos", () => {
  for (const production of [true, false]) {
    const headers = staticSecurityHeaders(production);
    assert.deepEqual(
      headers.find((header) => header.key === NOSNIFF_HEADER),
      { key: NOSNIFF_HEADER, value: NOSNIFF_VALUE },
    );
    assert.deepEqual(
      headers.find((header) => header.key === PERMISSIONS_POLICY_HEADER),
      { key: PERMISSIONS_POLICY_HEADER, value: PERMISSIONS_POLICY_VALUE },
    );
    const keys = headers.map((header) => header.key);
    assert.equal(keys.includes("X-Frame-Options"), false);
    assert.equal(keys.includes("Referrer-Policy"), false);
    assert.equal(keys.includes("Content-Security-Policy"), false);
    assert.equal(keys.includes("Content-Security-Policy-Report-Only"), false);
  }
});

test("next.config delega las cabeceras estáticas y no activa SRI", () => {
  const source = readFileSync("next.config.ts", "utf8");
  assert.match(source, /source: "\/:path\*"/);
  assert.match(source, /staticSecurityHeaders\(process\.env\.NODE_ENV === "production"\)/);
  assert.match(source, /serverExternalPackages:\s*\["geoip-lite"\]/);
  assert.equal(source.includes("experimental"), false);
});

test("S6: Permissions-Policy habilita geolocalización solo al propio origen y queda documentado", () => {
  assert.equal(
    PERMISSIONS_POLICY_VALUE,
    "camera=(), microphone=(), geolocation=(self)",
  );
  const docs = readFileSync("docs/ops/cabeceras-seguridad.md", "utf8");
  assert.match(docs, /Permissions-Policy: camera=\(\), microphone=\(\), geolocation=\(self\)/);
});

test("referrer único: default en HTML y no-referrer en rutas sensibles", () => {
  const login = proxy(new NextRequest("http://localhost/login"));
  assert.equal(login.headers.get("Referrer-Policy"), DEFAULT_REFERRER_POLICY);

  for (const path of ["/pedido/abc", "/admin-preview/abc", "/checkout/pago", "/api/orders"]) {
    const response = proxy(new NextRequest(`http://localhost${path}`));
    assert.equal(response.headers.get("Referrer-Policy"), SENSITIVE_REFERRER_POLICY, path);
    assert.equal(response.headers.get("Referrer-Policy")?.includes(","), false, path);
  }

  const api = proxy(new NextRequest("http://localhost/api/health"));
  assert.equal(api.headers.get("Referrer-Policy"), null);
});
