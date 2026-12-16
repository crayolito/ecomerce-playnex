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

export type CspMode = "off" | "report-only" | "enforce";

/** Ausente o desconocido queda en report-only: enforce no se enciende por accidente. */
export function resolveCspMode(raw: string | undefined): CspMode {
  if (raw === "off" || raw === "enforce") return raw;
  return "report-only";
}

/** 16 bytes criptográficos. No se cachea ni se loguea. */
export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function buildEnforceCsp(input: {
  development: boolean;
  frameAncestors: FrameAncestors;
  nonce: string;
}): { name: typeof CSP_ENFORCE_HEADER; value: string } {
  const evalSrc = input.development ? " 'unsafe-eval'" : "";
  const scriptSrc = `script-src 'self' 'nonce-${input.nonce}' 'strict-dynamic'${evalSrc} ${CLOUDFLARE}`;
  const styleSrc = input.development ? "style-src 'self' 'unsafe-inline'" : "style-src 'self'";
  const value = [
    "default-src 'self'",
    scriptSrc,
    styleSrc,
    "style-src-attr 'unsafe-inline'",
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
  return { name: CSP_ENFORCE_HEADER, value };
}

export type DocumentCsp = {
  mode: CspMode;
  header: { name: string; value: string } | null;
  nonce: string | null;
};

/**
 * Report-only no lleva nonce ni header CSP en el request: Next usa ese header
 * para inyectar nonces y eso volvería dinámico el HTML. Enforce existe para
 * poder probarlo; el default y el deploy quedan en report-only.
 */
export function decideDocumentCsp(input: {
  mode: CspMode;
  pathname: string;
  development: boolean;
  frameAncestors: FrameAncestors;
}): DocumentCsp {
  if (!shouldEmitCsp(input.pathname) || input.mode === "off") {
    return { mode: input.mode, header: null, nonce: null };
  }
  if (input.mode === "enforce") {
    const nonce = createNonce();
    return { mode: "enforce", header: buildEnforceCsp({ ...input, nonce }), nonce };
  }
  return { mode: "report-only", header: buildReportOnlyCsp(input), nonce: null };
}
