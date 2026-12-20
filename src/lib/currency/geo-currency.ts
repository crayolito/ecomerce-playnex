import type { StoreCurrency } from "./store-currency";

/**
 * Normaliza un código de país ISO 3166-1 alfa-2 (trim + mayúsculas). Cualquier
 * otro valor (vacío, `null`, más de dos letras, símbolos) → `null`.
 */
export function normalizeCountryCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const normalized = raw.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(normalized) ? normalized : null;
}

/**
 * Moneda objetivo sugerida por país (spec `admin-catalogo-shopify-geo`, S6):
 * Bolivia → BOB; cualquier otro país conocido, `OTHER` o desconocido → USD.
 * Si la moneda objetivo no es vendible, devuelve `null` para que el caller caiga
 * al default efectivo del Admin. `null`/vacío → `null`.
 */
export function resolveCurrencyForCountry(
  country: string | null | undefined,
  sellable: readonly StoreCurrency[],
): StoreCurrency | null {
  if (typeof country !== "string") return null;
  const normalized = country.trim().toUpperCase();
  if (normalized === "") return null;
  if (normalized === "BO") {
    return sellable.includes("BOB") ? "BOB" : null;
  }
  return sellable.includes("USD") ? "USD" : null;
}
