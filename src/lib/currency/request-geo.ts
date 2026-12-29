import "server-only";
import { cookies, headers } from "next/headers";
import { resolveClientIp } from "../net/client-ip";
import { geoCountryFromIp } from "./geo-country";
import {
  GEO_COUNTRY_COOKIE,
  parseGeoCountryCookie,
} from "./geo-cookie";
import { priceRegionForCountry, type PriceRegion } from "./region-pricing";

/**
 * País del request para resolver la moneda (S6): primero la cookie que dejó la
 * geolocalización del navegador (`BO`/`OTHER`); si no hay, se infiere por la IP
 * pública confiable (`TRUST_PROXY_HOPS`). Cualquier fallo (fuera de request,
 * tests sin contexto de `next/headers`, base GeoIP ausente) → `null`.
 */
export async function readGeoCountry(): Promise<string | null> {
  try {
    const jar = await cookies();
    const fromCookie = parseGeoCountryCookie(
      jar.get(GEO_COUNTRY_COOKIE)?.value,
    );
    if (fromCookie !== null) return fromCookie;
    const requestHeaders = await headers();
    const ip = resolveClientIp({ headers: requestHeaders });
    return geoCountryFromIp(ip);
  } catch {
    return null;
  }
}

// The cookie is written by the browser, so for pricing it only fills in when the IP gives nothing.
function priceRegionOf(requestHeaders: Headers, rawCookie: string | null | undefined): PriceRegion {
  const fromIp = geoCountryFromIp(resolveClientIp({ headers: requestHeaders }));
  return priceRegionForCountry(fromIp ?? parseGeoCountryCookie(rawCookie));
}

function geoCookieFromHeader(header: string | null): string | null {
  for (const part of (header ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === GEO_COUNTRY_COOKIE) return rest.join("=");
  }
  return null;
}

/** Price region for Route Handlers. */
export function priceRegionFromRequest(request: { headers: Headers }): PriceRegion {
  return priceRegionOf(request.headers, geoCookieFromHeader(request.headers.get("cookie")));
}

/** Price region for Server Components. Outside a request context → foreign. */
export async function readPriceRegion(): Promise<PriceRegion> {
  try {
    const [requestHeaders, jar] = await Promise.all([headers(), cookies()]);
    return priceRegionOf(requestHeaders, jar.get(GEO_COUNTRY_COOKIE)?.value);
  } catch {
    return priceRegionForCountry(null);
  }
}

/**
 * Asks the browser for a location when neither the IP nor the geo cookie gives a
 * country. A chosen currency does not settle the price region. Any failure → `false`.
 */
export async function shouldPromptBrowserGeolocation(): Promise<boolean> {
  try {
    await cookies();
    return (await readGeoCountry()) === null;
  } catch {
    return false;
  }
}
