/**
 * U6/T22 — headers de privacidad por `src/proxy.ts` (AC-SF-18).
 * Se ejercita el proxy real de Next (`NextRequest`/`NextResponse`) sobre HTML,
 * payload RSC (`?_rsc=`) y API, más un control negativo fuera del matcher.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { config, isNoStorePath, proxy } from "../../src/proxy.ts";

const NO_STORE_PATHS = [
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
];

test("matcher obligatorio: los 5 grupos de rutas sensibles (AC-SF-18)", () => {
  assert.deepEqual(config.matcher, [
    "/pedido/:path*",
    "/checkout/pago/:path*",
    "/api/orders/:path*",
    "/verificar-correo/:path*",
    "/recuperar-contrasena/:path*",
  ]);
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
  for (const path of ["/", "/productos/x", "/carrito", "/api/health", "/pedidos"]) {
    assert.equal(isNoStorePath(path), false, `${path} no debería estar en el matcher`);
    const response = proxy(new NextRequest(`http://localhost${path}`));
    assert.equal(response.headers.get("Cache-Control"), null);
    assert.equal(response.headers.get("Referrer-Policy"), null);
  }
});

test("prefijos: `/pedido` cubre subrutas pero no `/pedidos`", () => {
  assert.equal(isNoStorePath("/pedido"), true);
  assert.equal(isNoStorePath("/pedido/x"), true);
  assert.equal(isNoStorePath("/pedidos"), false);
  assert.equal(isNoStorePath("/api/orders"), true);
  assert.equal(isNoStorePath("/api/ordersx"), false);
});
