/**
 * Cabeceras que no dependen de la ruta. HSTS empieza en un día y solo en
 * producción: un navegador que ya lo vio lo recuerda hasta que vence, así que
 * no se alarga ni se agregan `includeSubDomains` ni `preload` en esta unidad.
 * Cómo subirlo está en `docs/ops/cabeceras-seguridad.md`.
 */

export const HSTS_HEADER = "Strict-Transport-Security";
export const HSTS_VALUE = "max-age=86400";
export const NOSNIFF_HEADER = "X-Content-Type-Options";
export const NOSNIFF_VALUE = "nosniff";
export const PERMISSIONS_POLICY_HEADER = "Permissions-Policy";
export const PERMISSIONS_POLICY_VALUE = "camera=(), microphone=(), geolocation=(self)";
export const DEFAULT_REFERRER_POLICY = "strict-origin-when-cross-origin";
export const SENSITIVE_REFERRER_POLICY = "no-referrer";

export type StaticSecurityHeader = { key: string; value: string };

export function staticSecurityHeaders(production: boolean): StaticSecurityHeader[] {
  const headers: StaticSecurityHeader[] = [
    { key: NOSNIFF_HEADER, value: NOSNIFF_VALUE },
    { key: PERMISSIONS_POLICY_HEADER, value: PERMISSIONS_POLICY_VALUE },
  ];
  if (production) headers.push({ key: HSTS_HEADER, value: HSTS_VALUE });
  return headers;
}

/** El default solo entra si la ruta todavía no fijó `no-referrer` y es un documento. */
export function applyDefaultReferrer(
  headers: { has(name: string): boolean; set(name: string, value: string): void },
  isDocument: boolean,
): void {
  if (!isDocument || headers.has("Referrer-Policy")) return;
  headers.set("Referrer-Policy", DEFAULT_REFERRER_POLICY);
}
