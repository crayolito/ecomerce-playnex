/**
 * Política CSP pura. El proxy es el único emisor: una respuesta no puede
 * llevar a la vez `Content-Security-Policy` y `Content-Security-Policy-Report-Only`.
 * La API no es un documento, así que no recibe CSP (el matcher de observabilidad
 * sigue cubriéndola para correlación).
 */

export const CSP_REPORT_PATH = "/api/csp-report";
export const CSP_REPORT_ONLY_HEADER = "Content-Security-Policy-Report-Only";
export const CSP_ENFORCE_HEADER = "Content-Security-Policy";

const CLOUDFLARE = "https://challenges.cloudflare.com";
const CLOUDINARY_API = "https://api.cloudinary.com";

export type FrameAncestors = "'none'" | "'self'";

export function shouldEmitCsp(pathname: string): boolean {
  return pathname !== "/api" && !pathname.startsWith("/api/");
}

export function buildReportOnlyCsp(input: {
  development: boolean;
  frameAncestors: FrameAncestors;
}): { name: typeof CSP_REPORT_ONLY_HEADER; value: string } {
  const scriptSrc = input.development
    ? `script-src 'self' 'unsafe-inline' 'unsafe-eval' ${CLOUDFLARE}`
    : `script-src 'self' 'unsafe-inline' ${CLOUDFLARE}`;
  const value = [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self'",
    `connect-src 'self' ${CLOUDFLARE} ${CLOUDINARY_API}`,
    `frame-src ${CLOUDFLARE}`,
    `frame-ancestors ${input.frameAncestors}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "upgrade-insecure-requests",
    `report-uri ${CSP_REPORT_PATH}`,
  ].join("; ");
  return { name: CSP_REPORT_ONLY_HEADER, value };
}

export function applyDocumentCsp(
  headers: { set(name: string, value: string): void },
  pathname: string,
  input: { development: boolean; frameAncestors: FrameAncestors },
): void {
  if (!shouldEmitCsp(pathname)) return;
  const header = buildReportOnlyCsp(input);
  headers.set(header.name, header.value);
}
