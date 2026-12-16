/**
 * canonical-host-www (S1): redirección canónica `www` → apex en el proxy.
 * Helper puro + proxy real de Next (308 con ruta/query, correlación y CSP única).
 */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { NextRequest } from "next/server";
import { proxy } from "../../src/proxy.ts";
import { canonicalHostRedirectUrl } from "../../src/lib/security/canonical-host.ts";
import { CSP_ENFORCE_HEADER, CSP_REPORT_ONLY_HEADER } from "../../src/lib/security/csp.ts";

const APP_URL = "https://playnexstore.com";

afterEach(() => {
  delete process.env.NEXT_PUBLIC_APP_URL;
});

test("helper: www con ruta y query redirige al apex de NEXT_PUBLIC_APP_URL", () => {
  assert.equal(
    canonicalHostRedirectUrl({
      host: "www.playnexstore.com",
      pathname: "/login",
      search: "?x=1",
      appUrl: APP_URL,
    }),
    "https://playnexstore.com/login?x=1",
  );
});

test("helper: normaliza mayúsculas y puerto; conserva la query de API", () => {
  assert.equal(
    canonicalHostRedirectUrl({
      host: "WWW.PlayNexStore.com:443",
      pathname: "/api/auth/google/start",
      search: "?intent=login",
      appUrl: APP_URL,
    }),
    "https://playnexstore.com/api/auth/google/start?intent=login",
  );
});

test("helper: sin NEXT_PUBLIC_APP_URL deriva el apex del host con https", () => {
  assert.equal(
    canonicalHostRedirectUrl({
      host: "www.playnexstore.com:3000",
      pathname: "/soporte",
      search: "",
    }),
    "https://playnexstore.com/soporte",
  );
});

test("helper: apex, host vacío, dominio ajeno o appUrl en www no redirigen", () => {
  for (const host of [null, undefined, "", "playnexstore.com", "www.otro-dominio.com", "playnexstore.com:443"]) {
    assert.equal(
      canonicalHostRedirectUrl({ host, pathname: "/login", search: "", appUrl: APP_URL }),
      null,
      `host=${String(host)}`,
    );
  }
  assert.equal(
    canonicalHostRedirectUrl({
      host: "www.playnexstore.com",
      pathname: "/",
      search: "",
      appUrl: "https://www.playnexstore.com",
    }),
    null,
    "app configurada en www no debe redirigir a sí misma",
  );
});

test("proxy: www → 308 al apex con correlación y una sola CSP report-only", () => {
  process.env.NEXT_PUBLIC_APP_URL = APP_URL;
  const response = proxy(new NextRequest("http://www.playnexstore.com/login?x=1"));
  assert.equal(response.status, 308);
  assert.equal(response.headers.get("location"), "https://playnexstore.com/login?x=1");
  assert.match(response.headers.get("x-correlation-id") ?? "", /^[0-9a-f-]{36}$/);
  assert.match(response.headers.get("x-request-id") ?? "", /^[0-9a-f-]{36}$/);
  assert.ok(response.headers.get(CSP_REPORT_ONLY_HEADER));
  assert.equal(response.headers.get(CSP_ENFORCE_HEADER), null);
});

test("proxy: www en API de OAuth redirige al apex con query y POST conserva 308", () => {
  process.env.NEXT_PUBLIC_APP_URL = APP_URL;
  const start = proxy(
    new NextRequest("http://www.playnexstore.com/api/auth/google/start?intent=login"),
  );
  assert.equal(start.status, 308);
  assert.equal(
    start.headers.get("location"),
    "https://playnexstore.com/api/auth/google/start?intent=login",
  );
  const post = proxy(
    new NextRequest("http://www.playnexstore.com/login", { method: "POST" }),
  );
  assert.equal(post.status, 308);
  assert.equal(post.headers.get("location"), "https://playnexstore.com/login");
});

test("proxy: apex y host ajeno siguen el flujo normal sin redirect", () => {
  process.env.NEXT_PUBLIC_APP_URL = APP_URL;
  for (const url of ["https://playnexstore.com/login", "https://www.otro-dominio.com/login"]) {
    const response = proxy(new NextRequest(url));
    assert.equal(response.status, 200, url);
    assert.equal(response.headers.get("location"), null, url);
  }
});
