/**
 * Host canónico del sitio (`canonical-host-www`, S1): `www.<apex>` redirige
 * 308 al apex configurado en `NEXT_PUBLIC_APP_URL` conservando ruta y query.
 * La cookie de state de OAuth es host-only y el callback vive en el apex:
 * entrar por `www` dejaba el flujo de Google sin cookie.
 */

export type CanonicalHostInput = {
  host: string | null | undefined;
  pathname: string;
  search: string;
  appUrl?: string;
};

function normalizeHost(raw: string): string {
  return raw.trim().toLowerCase().replace(/:\d+$/, "");
}

/**
 * Devuelve la URL canónica si el host es `www.<apex>`; `null` en cualquier
 * otro caso. Si `appUrl` está definida, el host entrante debe pertenecer a ese
 * dominio (host o apex); un dominio ajeno nunca se redirige.
 */
export function canonicalHostRedirectUrl(input: CanonicalHostInput): string | null {
  const raw = input.host?.trim().toLowerCase() ?? "";
  if (!raw) return null;
  const host = normalizeHost(raw);
  if (!host.startsWith("www.")) return null;
  const apexHost = host.slice(4);
  if (!apexHost) return null;

  let origin = `https://${apexHost}`;
  const appUrlRaw = input.appUrl?.trim();
  if (appUrlRaw) {
    let parsed: URL;
    try {
      parsed = new URL(appUrlRaw);
    } catch {
      return null;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const appHost = parsed.hostname.toLowerCase();
    if (appHost === host) return null;
    if (appHost !== apexHost) return null;
    origin = parsed.origin;
  }
  return `${origin}${input.pathname}${input.search}`;
}
