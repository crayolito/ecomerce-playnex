import "server-only";
import { cookies, headers } from "next/headers";
import { resolveClientIp } from "../net/client-ip";
import { geoCountryFromIp } from "./geo-country";
import {
  GEO_COUNTRY_COOKIE,
  parseGeoCountryCookie,
} from "./geo-cookie";
import { CURRENCY_COOKIE } from "./store-currency";
import { parseStoreCurrencyStrict } from "./effective-currency";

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

/**
 * Solo pide geolocalización al navegador cuando ninguna otra señal resolvió la
 * moneda: sin cookie explícita de moneda, sin cookie geográfica válida y sin
 * país por IP (p. ej. localhost o IP sin datos). Cualquier fallo → `false`.
 */
export async function shouldPromptBrowserGeolocation(): Promise<boolean> {
  try {
    const jar = await cookies();
    if (
      parseStoreCurrencyStrict(jar.get(CURRENCY_COOKIE)?.value) !== null
    ) {
      return false;
    }
    if (
      parseGeoCountryCookie(jar.get(GEO_COUNTRY_COOKIE)?.value) !== null
    ) {
      return false;
    }
    return (await readGeoCountry()) === null;
  } catch {
    return false;
  }
}
