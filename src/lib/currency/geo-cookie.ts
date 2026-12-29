/**
 * Cookie de país inferido por geolocalización del navegador. No es un dato
 * sensible: solo distingue Bolivia (`BO`) del resto del mundo (`OTHER`) y nunca
 * pisa una preferencia explícita de moneda (`playnex_currency`).
 */
export const GEO_COUNTRY_COOKIE = "playnex_geo_country";
/** Lets already-fetched client quotes refresh after the cookie is written. */
export const GEO_COUNTRY_CHANGED_EVENT = "pnx:geo-country-changed";
export const GEO_COUNTRY_COOKIE_MAX_AGE_SEC = 60 * 60 * 24 * 365;

export type GeoCountryCookie = "BO" | "OTHER";

/** Cookie cruda → valor canónico o `null` (cualquier cosa fuera de BO/OTHER se ignora). */
export function parseGeoCountryCookie(raw: unknown): GeoCountryCookie | null {
  if (typeof raw !== "string") return null;
  const normalized = raw.trim().toUpperCase();
  return normalized === "BO" || normalized === "OTHER" ? normalized : null;
}

/** País que espera el resolvedor de moneda (`"BO" | "OTHER" | null`). */
export function geoCountryForResolver(raw: unknown): "BO" | "OTHER" | null {
  return parseGeoCountryCookie(raw);
}
