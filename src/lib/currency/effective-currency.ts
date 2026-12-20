import { resolveCurrencyForCountry } from "./geo-currency";
import type { StoreCurrency } from "./store-currency";

/**
 * Precedencia de la moneda efectiva por request (spec `moneda-region` D1/D10 y
 * `admin-catalogo-shopify-geo` S6).
 *
 * Puro: no hace I/O. El caller calcula `sellable` (monedas con al menos un riel
 * habilitado y sin bloqueo de release) en el request y lo pasa ya resuelto.
 *
 * Orden: cookie explícita vendible > país sugerido > default efectivo del Admin.
 * El país llega de la cookie geográfica o de la IP pública; `null` conserva el
 * comportamiento histórico (default del Admin) y un país no nulo distinto de
 * `BO` (p. ej. `US`/`OTHER`) sugiere USD si es vendible.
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
  /** País sugerido (`"BO"`, `"OTHER"`, ISO alfa-2) o `null` para el default del Admin. */
  country: string | null;
  adminDefault: StoreCurrency;
  sellable: SellableCurrencies;
};

/**
 * Estado del selector del header (AC-MR-03b): solo monedas vendibles, y una cookie
 * de una moneda no vendible se ignora a favor de la efectiva del servidor.
 * Invariante del caller: si `sellable` no está vacío, `serverCurrency` pertenece a él
 * (el servidor resuelve la efectiva contra las mismas monedas cobrables).
 */
export function resolveCurrencySelector(input: {
  /** Cookie cruda ya parseada (`readStoredCurrency`), o `null` en SSR/sin preferencia. */
  storedCookie: StoreCurrency | null;
  /** Cobrables ahora; `undefined` = el caller no tiene el dato y no se ofrecen alternativas. */
  sellable: SellableCurrencies | null | undefined;
  /** Etiqueta que resolvió el servidor para este request. */
  serverCurrency: StoreCurrency;
}): { options: StoreCurrency[]; selected: StoreCurrency; canSwitch: boolean } {
  const options =
    input.sellable && input.sellable.length > 0
      ? [...input.sellable]
      : [input.serverCurrency];
  // Una cookie no vendible se ignora: manda la efectiva del servidor.
  let selected = input.serverCurrency;
  // Stryker disable next-line ConditionalExpression: mutante equivalente (con null, includes(null) siempre false).
  if (input.storedCookie !== null && options.includes(input.storedCookie)) {
    selected = input.storedCookie;
  }
  return { options, selected, canSwitch: options.length > 1 };
}

/** Moneda efectiva del request. `null` ⇒ ninguna moneda vendible. */
export function resolveEffectiveCurrency(
  input: EffectiveCurrencyInput,
): StoreCurrency | null {
  const cookie = parseStoreCurrencyStrict(input.cookie);
  // Stryker disable next-line ConditionalExpression: mutante equivalente — con `cookie === null`,
  // `sellable.includes(null)` siempre es false, así que el guard no cambia el resultado.
  if (cookie !== null && input.sellable.includes(cookie)) return cookie;

  if (input.country !== null) {
    const byCountry = resolveCurrencyForCountry(input.country, input.sellable);
    if (byCountry !== null) return byCountry;
  }

  return resolveEffectiveDefaultCurrency({
    adminDefault: input.adminDefault,
    sellable: input.sellable,
  });
}
