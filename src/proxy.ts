import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  ADMIN_GATE_COOKIE_MAX_AGE_SEC,
  ADMIN_GATE_COOKIE_NAME,
  ADMIN_GATE_NOT_FOUND_PATH,
  isAdminAreaPath,
  isAdminGateEntryMatch,
  isAdminGateEntryPath,
  readAdminGateSecret,
  signAdminGateCookie,
  verifyAdminGateCookie,
} from "./features/admin/lib/admin-gate";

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

const NO_INDEX_PREFIXES = ["/pedido", "/checkout/pago"] as const;

/** Rutas con tokens que nunca deben indexarse ni filtrar referrer. */
export function isNoIndexPath(pathname: string): boolean {
  return NO_INDEX_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/** Preview admin (`/admin-preview/...`): nunca cachear ni indexar ni permitir framing ajeno. */
export function isPreviewPath(pathname: string): boolean {
  return pathname === "/admin-preview" || pathname.startsWith("/admin-preview/");
}

function adminGateNotFoundResponse(request: NextRequest): NextResponse {
  // Rewrite a un segmento que no es slug público válido: `(shop)/[slug]` llama
  // `notFound()` y responde el mismo 404 del sitio, sin exponer /admin.
  return NextResponse.rewrite(new URL(ADMIN_GATE_NOT_FOUND_PATH, request.url));
}

function warnAdminGateDisabled(): void {
  console.warn(
    JSON.stringify({
      type: "security",
      event: "admin_gate_disabled",
      reason: "secret_missing",
      at: new Date().toISOString(),
    }),
  );
}

export function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const adminGateSecret = readAdminGateSecret(process.env);

  if (isAdminGateEntryPath(pathname)) {
    if (!adminGateSecret) {
      warnAdminGateDisabled();
      return NextResponse.next();
    }
    const method = request.method.toUpperCase();
    if (
      (method === "GET" || method === "HEAD") &&
      isAdminGateEntryMatch(pathname, adminGateSecret)
    ) {
      const response = NextResponse.redirect(new URL("/admin", request.url), 303);
      response.cookies.set({
        name: ADMIN_GATE_COOKIE_NAME,
        value: signAdminGateCookie(adminGateSecret),
        httpOnly: true,
        secure: true,
        sameSite: "strict",
        path: "/",
        maxAge: ADMIN_GATE_COOKIE_MAX_AGE_SEC,
      });
      response.headers.set("Cache-Control", "no-store");
      response.headers.set("Referrer-Policy", "no-referrer");
      response.headers.set("X-Robots-Tag", "noindex");
      return response;
    }
    return adminGateNotFoundResponse(request);
  }

  if (isAdminAreaPath(pathname)) {
    if (!adminGateSecret) {
      warnAdminGateDisabled();
    } else if (
      !verifyAdminGateCookie(
        request.cookies.get(ADMIN_GATE_COOKIE_NAME)?.value,
        adminGateSecret,
      )
    ) {
      return adminGateNotFoundResponse(request);
    }
  }

  const response = NextResponse.next();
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
  if (isNoIndexPath(pathname)) {
    response.headers.set("X-Robots-Tag", "noindex");
  }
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
    "/admin/:path*",
    "/_admin-gate/:path*",
  ],
};
