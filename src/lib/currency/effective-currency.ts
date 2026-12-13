import type { StoreCurrency } from "./store-currency";

/**
 * Precedencia de la moneda efectiva por request (spec `moneda-region`, D1/D10).
 *
 * Puro: no hace I/O. El caller calcula `sellable` (monedas con al menos un riel
 * habilitado y sin bloqueo de release) en el request y lo pasa ya resuelto.
 *
 * Orden: cookie explícita vendible > país sugerido (v2) > default efectivo del
 * Admin. En v1 `country` siempre es `null`: el contrato ya lo acepta para que v2
 * enchufe el `GeoCountryPort` sin reescribir la precedencia.
 */

const OTHER: Record<StoreCurrency, StoreCurrency> = { BOB: "USD", USD: "BOB" };

/** Cookie cruda → moneda válida o `null` (sin caer al default: eso lo decide el caller). */
export function parseStoreCurrencyStrict(value: unknown): StoreCurrency | null {
  return value === "BOB" || value === "USD" ? value : null;
}

export type SellableCurrencies = readonly StoreCurrency[];

export type EffectiveDefaultInput = {
  /** `store_settings.default_currency`: la intención guardada por el Admin. */
  adminDefault: StoreCurrency;
  /** Monedas que se pueden cobrar en este request. */
  sellable: SellableCurrencies;
};

/**
 * Default efectivo: el guardado si es vendible; si no, la otra moneda vendible;
 * si ninguna lo es, `null` (la tienda queda "sin método de pago").
 * El valor guardado NO se reescribe: el fallback es solo de lectura.
 */
export function resolveEffectiveDefaultCurrency(
  input: EffectiveDefaultInput,
): StoreCurrency | null {
  if (input.sellable.includes(input.adminDefault)) return input.adminDefault;
  const other = OTHER[input.adminDefault];
  if (input.sellable.includes(other)) return other;
  return null;
}

export type EffectiveCurrencyInput = {
  /** Cookie `playnex_currency` cruda; una moneda no vendible se ignora. */
  cookie: string | null | undefined;
  /** v1: siempre `null`. v2: `"BO" | null` desde la base offline, solo sin cookie. */
  country: string | null;
  adminDefault: StoreCurrency;
  sellable: SellableCurrencies;
};

/** Moneda efectiva del request. `null` ⇒ ninguna moneda vendible. */
export function resolveEffectiveCurrency(
  input: EffectiveCurrencyInput,
): StoreCurrency | null {
  const cookie = parseStoreCurrencyStrict(input.cookie);
  // Stryker disable next-line ConditionalExpression: mutante equivalente — con `cookie === null`,
  // `sellable.includes(null)` siempre es false, así que el guard no cambia el resultado.
  if (cookie !== null && input.sellable.includes(cookie)) return cookie;

  // v1 no hay geo (el caller pasa null); el caso "BO" existe por contrato para v2.
  if (input.country === "BO" && input.sellable.includes("BOB")) return "BOB";

  return resolveEffectiveDefaultCurrency({
    adminDefault: input.adminDefault,
    sellable: input.sellable,
  });
}
