import { compareAmounts } from "../../../lib/currency/money";
import type { PriceRegion } from "../../../lib/currency/region-pricing";
import type { StoreCurrency } from "../../../lib/currency/store-currency";
import { CATALOG_UNAVAILABLE } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { SessionDTO } from "../../../lib/session/types";
import type { Queryable } from "./price-fx";
import { resolveUnitPrice, type ResolvedUnitPrice } from "./price-resolver";

/**
 * Precios de un request: rol + moneda salen de la sesión y la cookie, nunca de un parámetro del
 * cliente ni de un valor cacheado. NO lleva `'use cache'` (tests/catalogo/price-cache-leak).
 */

export type RequestPriceContext = {
  session: SessionDTO | null;
  currency: StoreCurrency;
  region?: PriceRegion;
};

export type VariantPriceResult =
  | { ok: true; variantId: string; price: ResolvedUnitPrice }
  | { ok: false; variantId: string; code: string };

export type ResolveFn = typeof resolveUnitPrice;

/**
 * En secuencia a propósito: el pool tiene pocas conexiones y cada tarjeta de un listado ya corre
 * en paralelo con las demás.
 */
export async function resolveVariantPrices(
  variantIds: readonly string[],
  context: RequestPriceContext,
  db: Queryable,
  resolve: ResolveFn = resolveUnitPrice,
): Promise<VariantPriceResult[]> {
  const results: VariantPriceResult[] = [];
  for (const variantId of variantIds) {
    try {
      const price = await resolve({
        variantId,
        session: context.session,
        currency: context.currency,
        region: context.region,
        pool: db,
      });
      results.push({ ok: true, variantId, price });
    } catch (error) {
      if (error instanceof BusinessError) {
        results.push({ ok: false, variantId, code: error.code });
        continue;
      }
      // Falla de infraestructura: el detalle queda en logs, el usuario solo ve el código.
      console.error("catalog price resolution failed", { variantId, error });
      results.push({ ok: false, variantId, code: CATALOG_UNAVAILABLE });
    }
  }
  return results;
}

export type DisplayPrice =
  | { ok: true; amount: string; currency: StoreCurrency; kind: "fijo" | "desde" }
  | { ok: false; code: string };

/** "Desde" = el menor importe resuelto; `fijo` si hay un solo precio distinto. */
export function pickLowestPrice(results: readonly VariantPriceResult[]): DisplayPrice {
  const priced = results.filter(
    (result): result is Extract<VariantPriceResult, { ok: true }> => result.ok,
  );
  if (priced.length === 0) {
    const firstError = results.find(
      (result): result is Extract<VariantPriceResult, { ok: false }> => !result.ok,
    );
    return { ok: false, code: firstError?.code ?? CATALOG_UNAVAILABLE };
  }

  let lowest = priced[0].price;
  let allEqual = true;
  for (const { price } of priced.slice(1)) {
    const order = compareAmounts(price.amount, lowest.amount);
    if (order !== 0) allEqual = false;
    if (order < 0) lowest = price;
  }
  return {
    ok: true,
    amount: lowest.amount,
    currency: lowest.currency,
    kind: allEqual ? "fijo" : "desde",
  };
}
