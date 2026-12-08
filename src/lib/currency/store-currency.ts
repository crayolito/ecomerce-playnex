/** Monedas de venta (spec catalogo): VES queda fuera del contrato. */
export const STORE_CURRENCIES = ["BOB", "USD"] as const;
export type StoreCurrency = (typeof STORE_CURRENCIES)[number];

export const DEFAULT_STORE_CURRENCY: StoreCurrency = "BOB";

/** Preferencia de display, no un dato sensible: el servidor la revalida en cada lectura. */
export const CURRENCY_COOKIE = "playnex_currency";
export const CURRENCY_COOKIE_MAX_AGE_SEC = 60 * 60 * 24 * 365;

export function isStoreCurrency(value: unknown): value is StoreCurrency {
  return value === "BOB" || value === "USD";
}

/** Valor desconocido o ausente → default; el resolver sigue rechazando todo lo que no sea BOB|USD. */
export function parseStoreCurrency(value: string | null | undefined): StoreCurrency {
  return isStoreCurrency(value) ? value : DEFAULT_STORE_CURRENCY;
}
