import geoip from "geoip-lite";
import {
  normalizeCountryCode,
  resolveCurrencyForCountry,
} from "./geo-currency";

export { normalizeCountryCode, resolveCurrencyForCountry };

/** Inyectable en tests: evita depender de la base GeoIP real. */
export type GeoLookup = (
  ip: string,
) => { country?: string | null } | null | undefined;

function defaultLookup(ip: string): { country?: string | null } | null {
  return geoip.lookup(ip);
}

/**
 * País ISO alfa-2 de una IP pública, o `null` si no hay IP, el lookup no
 * encuentra el rango o devuelve un país inválido. Nunca lanza: una base GeoIP
 * rota no debe tumbar el request.
 */
export function geoCountryFromIp(
  ip: string | null | undefined,
  lookup: GeoLookup = defaultLookup,
): string | null {
  if (typeof ip !== "string") return null;
  const trimmed = ip.trim();
  if (trimmed === "") return null;
  try {
    const result = lookup(trimmed);
    if (!result) return null;
    return normalizeCountryCode(result.country);
  } catch {
    return null;
  }
}
