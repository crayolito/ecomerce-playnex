/** Shared, client-safe rules for the four prices (region × role). No floats. */
import type { StoreCurrency } from "./store-currency";

export const PRICE_REGIONS = ["bolivia", "foreign"] as const;
export type PriceRegion = (typeof PRICE_REGIONS)[number];

export const MARKUP_KEYS = ["boliviaClient", "boliviaReseller", "foreignClient", "foreignReseller"] as const;
export type MarkupKey = (typeof MARKUP_KEYS)[number];
export type PriceMarkups = Record<MarkupKey, string>;

/** Empty means 0: the buyer pays the base. */
export type PriceMarkupsInput = Partial<Record<MarkupKey, string | null>>;

export const MARKUP_LABELS: Record<MarkupKey, string> = {
  boliviaClient: "Bolivia — Cliente",
  boliviaReseller: "Bolivia — Revendedor",
  foreignClient: "Extranjero — Cliente",
  foreignReseller: "Extranjero — Revendedor",
};

export function priceRegionForCountry(country: string | null | undefined): PriceRegion {
  return country?.trim().toUpperCase() === "BO" ? "bolivia" : "foreign";
}

/** Only for the admin preview, which has no buyer IP. */
export function priceRegionForDefaultCurrency(currency: StoreCurrency): PriceRegion {
  return currency === "BOB" ? "bolivia" : "foreign";
}

export function isValidMarkupPct(value: string): boolean {
  const match = /^(\d{1,4})(?:\.(\d{1,4}))?$/.exec(value);
  if (!match) return false;
  return BigInt(`${match[1]}${(match[2] ?? "").padEnd(4, "0")}`) <= BigInt(10_000_000);
}

export function emptyMarkups(): PriceMarkups {
  return { boliviaClient: "", boliviaReseller: "", foreignClient: "", foreignReseller: "" };
}

export function normalizedMarkups(input: PriceMarkupsInput | undefined): PriceMarkups {
  const result = emptyMarkups();
  for (const key of MARKUP_KEYS) result[key] = input?.[key] || "0";
  return result;
}

/** Mirrors SQL `round(base * (1 + pct / 100), 2)`. */
export function applyMarkupUsd(baseUsd: string, markupPct: string): string {
  const parse = (value: string) => {
    const match = /^(\d+)(?:\.(\d+))?$/.exec(value);
    if (!match) throw new Error("decimal inválido");
    const frac = match[2] ?? "";
    return { units: BigInt(`${match[1]}${frac}`), scale: frac.length };
  };
  const pow10 = (exp: number) => BigInt(`1${"0".repeat(exp)}`);
  const base = parse(baseUsd);
  const pct = parse(markupPct);
  const numerator = base.units * (BigInt(100) * pow10(pct.scale) + pct.units);
  // Cancels the /100 against the cents scale.
  const divisor = pow10(base.scale + pct.scale);
  const cents = (numerator * BigInt(2) + divisor) / (divisor * BigInt(2));
  const digits = cents.toString().padStart(3, "0");
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
}
