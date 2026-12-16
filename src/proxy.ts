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
import {
  CORRELATION_HEADER,
  REQUEST_ID_HEADER,
  newRequestId,
  resolveCorrelationId,
  type RequestIds,
} from "./lib/errors/correlation";
import {
  CSP_ENFORCE_HEADER,
  decideDocumentCsp,
  resolveCspMode,
  shouldEmitCsp,
  type DocumentCsp,
} from "./lib/security/csp";
import { canonicalHostRedirectUrl } from "./lib/security/canonical-host";
import { applyDefaultReferrer } from "./lib/security/security-headers";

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

function withRequestIds(request: NextRequest): { headers: Headers; ids: RequestIds } {
  const ids: RequestIds = {
    correlationId: resolveCorrelationId(request.headers.get(CORRELATION_HEADER)),
    // D2: `requestId` siempre es nuevo por request; un `x-request-id` entrante se ignora.
    requestId: newRequestId(),
  };
  const headers = new Headers(request.headers);
  headers.set(CORRELATION_HEADER, ids.correlationId);
  headers.set(REQUEST_ID_HEADER, ids.requestId);
  return { headers, ids };
}

function withCorrelation(response: NextResponse, ids: RequestIds): NextResponse {
  response.headers.set(CORRELATION_HEADER, ids.correlationId);
  response.headers.set(REQUEST_ID_HEADER, ids.requestId);
  return response;
}

/**
 * Una sola cabecera CSP por respuesta. En report-only no se copia al request:
 * Next leería ese header para poner nonces y el HTML dejaría de poder ser estático.
 */
function withDocumentCsp(
  response: NextResponse,
  pathname: string,
  csp: DocumentCsp,
): NextResponse {
  if (csp.header) response.headers.set(csp.header.name, csp.header.value);
  applyDefaultReferrer(response.headers, shouldEmitCsp(pathname));
  return response;
}

function adminGateNotFoundResponse(
  request: NextRequest,
  headers: Headers,
  ids: RequestIds,
): NextResponse {
  // Rewrite a un segmento que no es slug público válido: `(shop)/[slug]` llama
  // `notFound()` y responde el mismo 404 del sitio, sin exponer /admin.
  const response = NextResponse.rewrite(new URL(ADMIN_GATE_NOT_FOUND_PATH, request.url), {
    request: { headers },
  });
  return withCorrelation(response, ids);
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
  const { headers: requestHeaders, ids } = withRequestIds(request);
  const csp = decideDocumentCsp({
    mode: resolveCspMode(process.env.CSP_MODE),
    pathname,
    development: process.env.NODE_ENV === "development",
    frameAncestors: isPreviewPath(pathname) ? "'self'" : "'none'",
  });
  const canonicalUrl = canonicalHostRedirectUrl({
    host: request.headers.get("host") ?? request.nextUrl.hostname,
    pathname,
    search: request.nextUrl.search,
    appUrl: process.env.NEXT_PUBLIC_APP_URL,
  });
  if (canonicalUrl) {
    const response = NextResponse.redirect(canonicalUrl, 308);
    return withDocumentCsp(withCorrelation(response, ids), pathname, csp);
  }
  if (csp.mode === "enforce" && csp.header && csp.nonce) {
    requestHeaders.set("x-nonce", csp.nonce);
    requestHeaders.set(CSP_ENFORCE_HEADER, csp.header.value);
  }
  const adminGateSecret = readAdminGateSecret(process.env);

  if (isAdminGateEntryPath(pathname)) {
    if (!adminGateSecret) {
      warnAdminGateDisabled();
      return withDocumentCsp(
        withCorrelation(NextResponse.next({ request: { headers: requestHeaders } }), ids),
        pathname,
        csp,
      );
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
      return withDocumentCsp(withCorrelation(response, ids), pathname, csp);
    }
    return withDocumentCsp(adminGateNotFoundResponse(request, requestHeaders, ids), pathname, csp);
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
      return withDocumentCsp(adminGateNotFoundResponse(request, requestHeaders, ids), pathname, csp);
    }
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  withCorrelation(response, ids);
  if (isPreviewPath(pathname)) {
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Robots-Tag", "noindex");
    return withDocumentCsp(response, pathname, csp);
  }
  if (!isNoStorePath(pathname)) return withDocumentCsp(response, pathname, csp);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  if (isNoIndexPath(pathname)) {
    response.headers.set("X-Robots-Tag", "noindex");
  }
  return withDocumentCsp(response, pathname, csp);
}

export const config = {
  matcher: [
    // AC-OBS-01: el proxy corre en páginas y API; solo excluye estáticos,
    // imágenes de Next y assets con extensión (incluido favicon.ico).
    "/((?!_next/static|_next/image|favicon\\.ico|.*\\.[\\w]+$).*)",
  ],
};
