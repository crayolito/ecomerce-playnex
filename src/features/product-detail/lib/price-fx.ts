import "server-only";
import type { Pool } from "pg";
import { BusinessError } from "../../../lib/errors/problem";
import { FX_RATE_MISSING } from "../../../lib/errors/codes";
import { divideDecimalCeil, multiplyDecimal } from "./price-decimal";

export type StoreCurrency = "BOB" | "USD";

/** Pool o client de TX: el resolver corre igual dentro o fuera de una transacción. */
export type Queryable = Pick<Pool, "query">;

// BOB→USD no termina en decimales: 10 dígitos dejan el error muy por debajo del paso de redondeo.
const DIVISION_FRACTION_DIGITS = 10;

/** Último USD→BOB (tabla append-only); `null` si nunca se publicó una tasa. */
export async function loadLatestUsdToBobRate(db: Queryable): Promise<string | null> {
  const result = await db.query<{ rate: string }>(
    `SELECT rate::text AS rate
     FROM exchange_rates
     WHERE base_currency = 'USD' AND quote_currency = 'BOB'
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
  );
  return result.rows[0]?.rate ?? null;
}

export function convertCostToCurrency(
  costAmount: string,
  costCurrency: StoreCurrency,
  targetCurrency: StoreCurrency,
  rate: string | null,
): string {
  if (costCurrency === targetCurrency) return costAmount;
  if (rate === null) throw new BusinessError(FX_RATE_MISSING);
  if (costCurrency === "USD") return multiplyDecimal(costAmount, rate);
  return divideDecimalCeil(costAmount, rate, DIVISION_FRACTION_DIGITS);
}
