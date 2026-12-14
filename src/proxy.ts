import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Headers de privacidad del camino de venta (AC-SF-18). Storefront es dueño de este
 * archivo: Entrega y Cuenta lo referencian, no crean otro mecanismo.
 *
 * `no-store` + `no-referrer` van tanto en el HTML como en los payloads RSC (`?_rsc=`)
 * porque el proxy corre antes de cerrar la respuesta. El matcher es obligatorio: sin
 * él esto se aplicaría a estáticos e imágenes.
 */

export const NO_STORE_PREFIXES = [
  // Home: muestra destacados con precio en la moneda efectiva.
  "/",
  "/pedido",
  "/checkout/pago",
  "/api/orders",
  "/verificar-correo",
  "/recuperar-contrasena",
  // D6 (moneda-region): las páginas con precios/label de moneda nunca se
  // comparten entre monedas. `Vary: Cookie` no alcanza.
  "/carrito",
  "/catalogo",
  "/categoria",
  "/productos",
] as const;

/** Predicado puro (control negativo en tests): el path ¿pertenece al camino sensible? */
export function isNoStorePath(pathname: string): boolean {
  return NO_STORE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/** Preview admin (`/admin-preview/...`): nunca cachear ni indexar ni permitir framing ajeno. */
export function isPreviewPath(pathname: string): boolean {
  return pathname === "/admin-preview" || pathname.startsWith("/admin-preview/");
}

export function proxy(request: NextRequest) {
  const response = NextResponse.next();
  const pathname = request.nextUrl.pathname;
  if (isPreviewPath(pathname)) {
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Robots-Tag", "noindex");
    response.headers.set("Content-Security-Policy", "frame-ancestors 'self'");
    return response;
  }
  if (!isNoStorePath(pathname)) return response;
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}

export const config = {
  matcher: [
    "/",
    "/pedido/:path*",
    "/checkout/pago/:path*",
    "/api/orders/:path*",
    "/verificar-correo/:path*",
    "/recuperar-contrasena/:path*",
    // D6: páginas con importes/label por moneda.
    "/carrito/:path*",
    "/catalogo/:path*",
    "/categoria/:path*",
    "/productos/:path*",
    "/admin-preview/:path*",
  ],
};
