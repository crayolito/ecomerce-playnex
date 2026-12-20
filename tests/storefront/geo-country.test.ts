/**
 * S6 (`admin-catalogo-shopify-geo`): país → moneda, IP → país con lookup
 * inyectable, cookie geográfica y polígono local de Bolivia. Puro, sin BD.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { BOLIVIA_POLYGON, isInsideBolivia } from "../../src/lib/currency/bolivia-boundary.ts";
import {
  GEO_COUNTRY_COOKIE,
  GEO_COUNTRY_COOKIE_MAX_AGE_SEC,
  geoCountryForResolver,
  parseGeoCountryCookie,
} from "../../src/lib/currency/geo-cookie.ts";
import {
  geoCountryFromIp,
  normalizeCountryCode,
  resolveCurrencyForCountry,
} from "../../src/lib/currency/geo-country.ts";

const BOTH = ["BOB", "USD"] as const;

test("normalizeCountryCode acepta solo ISO alfa-2 y normaliza trim/mayúsculas", () => {
  assert.equal(normalizeCountryCode(" bo "), "BO");
  assert.equal(normalizeCountryCode("us"), "US");
  assert.equal(normalizeCountryCode("OTHER"), null);
  assert.equal(normalizeCountryCode("USA"), null);
  assert.equal(normalizeCountryCode("B"), null);
  assert.equal(normalizeCountryCode(""), null);
  assert.equal(normalizeCountryCode(null), null);
  assert.equal(normalizeCountryCode(undefined), null);
  assert.equal(normalizeCountryCode(591), null);
});

test("resolveCurrencyForCountry: BO→BOB, cualquier otro país/OTHER→USD, no vendible→null", () => {
  assert.equal(resolveCurrencyForCountry("BO", BOTH), "BOB");
  assert.equal(resolveCurrencyForCountry("bo", BOTH), "BOB");
  assert.equal(resolveCurrencyForCountry("US", BOTH), "USD");
  assert.equal(resolveCurrencyForCountry("OTHER", BOTH), "USD");
  assert.equal(resolveCurrencyForCountry("AR", BOTH), "USD");
  assert.equal(resolveCurrencyForCountry("BO", ["USD"]), null);
  assert.equal(resolveCurrencyForCountry("US", ["BOB"]), null);
  assert.equal(resolveCurrencyForCountry("OTHER", ["BOB"]), null);
  assert.equal(resolveCurrencyForCountry(null, BOTH), null);
  assert.equal(resolveCurrencyForCountry(undefined, BOTH), null);
  assert.equal(resolveCurrencyForCountry("", BOTH), null);
  assert.equal(resolveCurrencyForCountry("   ", BOTH), null);
});

test("geoCountryFromIp: lookup inyectado resuelve BO/US y tolera fallos", () => {
  assert.equal(geoCountryFromIp("200.87.0.1", () => ({ country: "bo" })), "BO");
  assert.equal(geoCountryFromIp("8.8.8.8", () => ({ country: "US" })), "US");
  assert.equal(geoCountryFromIp("8.8.8.8", () => ({ country: "INVALID" })), null);
  assert.equal(geoCountryFromIp("8.8.8.8", () => ({ country: null })), null);
  assert.equal(geoCountryFromIp("8.8.8.8", () => null), null);
  assert.equal(geoCountryFromIp("8.8.8.8", () => undefined), null);

  let called = 0;
  const spyLookup = () => {
    called += 1;
    return { country: "BO" };
  };
  assert.equal(geoCountryFromIp("200.87.0.1", spyLookup), "BO");
  assert.equal(called, 1);
  assert.equal(geoCountryFromIp(null, spyLookup), null);
  assert.equal(geoCountryFromIp(undefined, spyLookup), null);
  assert.equal(geoCountryFromIp("", spyLookup), null);
  assert.equal(geoCountryFromIp("   ", spyLookup), null);
  assert.equal(called, 1, "sin IP válida no se consulta el lookup");

  assert.equal(
    geoCountryFromIp("8.8.8.8", () => {
      throw new Error("base GeoIP rota");
    }),
    null,
  );
});

test("isInsideBolivia: polígono de 60 pares y los 4 puntos de referencia", () => {
  assert.equal(BOLIVIA_POLYGON.length, 60);
  assert.equal(isInsideBolivia(-16.5, -68.15), true, "La Paz");
  assert.equal(isInsideBolivia(-17.39, -66.16), true, "Cochabamba");
  assert.equal(isInsideBolivia(-17.78, -63.18), true, "Santa Cruz");
  assert.equal(isInsideBolivia(-23.55, -46.63), false, "São Paulo");
  assert.equal(isInsideBolivia(Number.NaN, -68.15), false);
  assert.equal(isInsideBolivia(-16.5, Number.POSITIVE_INFINITY), false);
});

test("cookie geográfica: solo BO u OTHER, sin distinguir mayúsculas ni espacios", () => {
  assert.equal(GEO_COUNTRY_COOKIE, "playnex_geo_country");
  assert.equal(GEO_COUNTRY_COOKIE_MAX_AGE_SEC, 60 * 60 * 24 * 365);
  assert.equal(parseGeoCountryCookie("bo"), "BO");
  assert.equal(parseGeoCountryCookie(" OTHER "), "OTHER");
  assert.equal(parseGeoCountryCookie("us"), null);
  assert.equal(parseGeoCountryCookie(""), null);
  assert.equal(parseGeoCountryCookie(null), null);
  assert.equal(parseGeoCountryCookie(undefined), null);
  assert.equal(parseGeoCountryCookie("BO\u0000"), null);

  assert.equal(geoCountryForResolver("BO"), "BO");
  assert.equal(geoCountryForResolver("other"), "OTHER");
  assert.equal(geoCountryForResolver(null), null);
  assert.equal(geoCountryForResolver("US"), null);
});
