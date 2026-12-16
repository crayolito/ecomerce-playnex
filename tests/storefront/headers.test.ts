/**
 * U6/T22 — headers de privacidad por `src/proxy.ts` (AC-SF-18, ampliado por
 * D6 de `moneda-region`: las páginas con precios/label de moneda también son
 * `no-store`). Se ejercita el proxy real de Next sobre HTML, payload RSC
 * (`?_rsc=`) y API, más un control negativo fuera del matcher.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { config, isNoStorePath, isPreviewPath, proxy } from "../../src/proxy.ts";
import { buildReportOnlyCsp, CSP_ENFORCE_HEADER, CSP_REPORT_ONLY_HEADER } from "../../src/lib/security/csp.ts";
import { DEFAULT_REFERRER_POLICY } from "../../src/lib/security/security-headers.ts";

const NO_STORE_PATHS = [
  "/",
  "/pedido/abc123",
  "/checkout/pago",
  "/checkout/pago/token123/qr",
  "/api/orders",
  "/api/orders/token123",
  "/api/orders/token123/payment",
  // AC-S6/AC-V6 (Cuenta): la página real es la ruta base con el token en query
  // (`:path*` matchea cero segmentos), más la variante con segmento.
  "/verificar-correo?token=abc",
  "/verificar-correo/token",
  "/recuperar-contrasena?token=abc",
  "/recuperar-contrasena/token",
  // D6 (moneda-region): páginas con importes o label de moneda.
  "/carrito",
  "/catalogo?page=2",
  "/categoria/gift-cards",
  "/productos/steam-10",
];

test("matcher obligatorio: rutas sensibles + páginas con moneda (AC-SF-18, D6, AC-OBS-01)", () => {
  // AC-OBS-01 (D11): el matcher se amplía a páginas y API; excluye estáticos,
  // imágenes de Next, assets con extensión y favicon.ico.
  assert.deepEqual(config.matcher, [
    "/((?!_next/static|_next/image|favicon\\.ico|.*\\.[\\w]+$).*)",
  ]);
});

test("correlación: x-correlation-id y x-request-id en páginas y API (AC-OBS-01/02)", () => {
  for (const path of ["/", "/pedido/abc", "/admin-preview/abc", "/login", "/api/orders"]) {
    const response = proxy(new NextRequest(`http://localhost${path}`));
    assert.match(response.headers.get("x-correlation-id") ?? "", /^[0-9a-f-]{36}$/, path);
    assert.match(response.headers.get("x-request-id") ?? "", /^[0-9a-f-]{36}$/, path);
  }
});

test("preview admin: 4 headers en HTML y RSC (AC-PG-19)", () => {
  for (const path of ["/admin-preview/abc", "/admin-preview/abc?version=2"]) {
    for (const rsc of [false, true]) {
      const url = new URL(`http://localhost${path}`);
      if (rsc) url.searchParams.set("_rsc", "1a2b");
      const response = proxy(new NextRequest(url));
      assert.equal(response.headers.get("Cache-Control"), "no-store", String(url));
      assert.equal(response.headers.get("Referrer-Policy"), "no-referrer", String(url));
      assert.equal(response.headers.get("X-Robots-Tag"), "noindex", String(url));
      const csp = buildReportOnlyCsp({
        development: process.env.NODE_ENV === "development",
        frameAncestors: "'self'",
      });
      assert.equal(response.headers.get(CSP_REPORT_ONLY_HEADER), csp.value, String(url));
      assert.equal(response.headers.get(CSP_ENFORCE_HEADER), null, String(url));
    }
  }
});

test("preview negativo: /admin y /admin-previewx sin headers de preview", () => {
  for (const path of ["/admin", "/admin-previewx", "/admin-paginas"]) {
    assert.equal(isPreviewPath(path), false, path);
    const response = proxy(new NextRequest(`http://localhost${path}`));
    assert.equal(response.headers.get("Cache-Control"), null, path);
    assert.equal(response.headers.get("Referrer-Policy"), DEFAULT_REFERRER_POLICY, path);
    assert.equal(response.headers.get("X-Robots-Tag"), null, path);
    assert.equal(response.headers.get("Content-Security-Policy"), null, path);
  }
  assert.equal(isPreviewPath("/admin-preview"), true);
  assert.equal(isPreviewPath("/admin-preview/abc"), true);
  assert.equal(isNoStorePath("/admin-preview/abc"), false);
});

test("HTML y payload RSC reciben no-store + no-referrer", () => {
  for (const path of NO_STORE_PATHS) {
    for (const rsc of [false, true]) {
      const url = new URL(`http://localhost${path}`);
      if (rsc) url.searchParams.set("_rsc", "1a2b");
      const response = proxy(new NextRequest(url));
      assert.equal(
        response.headers.get("Cache-Control"),
        "no-store",
        `${url} sin Cache-Control`,
      );
      assert.equal(
        response.headers.get("Referrer-Policy"),
        "no-referrer",
        `${url} sin Referrer-Policy`,
      );
    }
  }
});

test("control negativo: fuera del matcher no se tocan los headers", () => {
  for (const path of ["/login", "/admin", "/api/health", "/pedidos", "/soporte"]) {
    assert.equal(isNoStorePath(path), false, `${path} no debería estar en el matcher`);
    const response = proxy(new NextRequest(`http://localhost${path}`));
    assert.equal(response.headers.get("Cache-Control"), null);
    assert.equal(
      response.headers.get("Referrer-Policy"),
      path.startsWith("/api/") ? null : DEFAULT_REFERRER_POLICY,
    );
  }
});

test("/pedido setea no-store no-referrer y X-Robots-Tag noindex", () => {
  for (const path of ["/pedido", "/pedido/abc123", "/pedido/abc123?_rsc=1a2b"]) {
    const response = proxy(new NextRequest(`http://localhost${path}`));
    assert.equal(response.headers.get("Cache-Control"), "no-store", path);
    assert.equal(response.headers.get("Referrer-Policy"), "no-referrer", path);
    assert.equal(response.headers.get("X-Robots-Tag"), "noindex", path);
    const csp = buildReportOnlyCsp({
      development: process.env.NODE_ENV === "development",
      frameAncestors: "'none'",
    });
    assert.equal(response.headers.get(CSP_REPORT_ONLY_HEADER), csp.value, path);
    assert.equal(response.headers.get(CSP_ENFORCE_HEADER), null, path);
  }
});

test("/checkout/pago setea no-store no-referrer y X-Robots-Tag noindex", () => {
  for (const path of ["/checkout/pago", "/checkout/pago/token123/qr"]) {
    const response = proxy(new NextRequest(`http://localhost${path}`));
    assert.equal(response.headers.get("Cache-Control"), "no-store", path);
    assert.equal(response.headers.get("Referrer-Policy"), "no-referrer", path);
    assert.equal(response.headers.get("X-Robots-Tag"), "noindex", path);
  }
});

test("prefijos: `/productos` cubre subrutas pero no `/pedidos`", () => {
  assert.equal(isNoStorePath("/pedido"), true);
  assert.equal(isNoStorePath("/pedido/x"), true);
  assert.equal(isNoStorePath("/pedidos"), false);
  assert.equal(isNoStorePath("/api/orders"), true);
  assert.equal(isNoStorePath("/api/ordersx"), false);
  assert.equal(isNoStorePath("/carrito"), true);
  assert.equal(isNoStorePath("/carrito/x"), true);
  assert.equal(isNoStorePath("/productos/steam-10"), true);
  assert.equal(isNoStorePath("/productosx"), false);
  assert.equal(isNoStorePath("/"), true);
});
