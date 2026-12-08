import "server-only";
import { Suspense } from "react";
import { formatMoney } from "../../../lib/currency/money";
import { getPool } from "../../../lib/db/pool";
import { priceErrorCopy } from "../../product-detail/lib/catalog-error-copy";
import { getRequestPriceContext } from "../../product-detail/lib/request-price-context";
import { pickLowestPrice, resolveVariantPrices } from "../../product-detail/lib/request-prices";

const PRICE_CLASS = "mt-auto font-medium tabular-nums text-text";

type PriceSlotProps = {
  variantIds: readonly string[];
};

/**
 * Único lugar de la tarjeta que depende de rol + moneda: dinámico, nunca cacheado.
 * El shell de la tarjeta (título, imagen) no contiene importes.
 */
async function PriceSlotContent({ variantIds }: PriceSlotProps) {
  const context = await getRequestPriceContext();
  const results = await resolveVariantPrices(variantIds, context, getPool());
  const display = pickLowestPrice(results);

  if (!display.ok) {
    return (
      <p className={PRICE_CLASS} data-testid="price-slot" data-state="unavailable">
        {priceErrorCopy(display.code)}
      </p>
    );
  }
  const prefix = display.kind === "desde" ? "Desde " : "";
  return (
    <p className={PRICE_CLASS} data-testid="price-slot" data-currency={display.currency}>
      {prefix}
      {formatMoney(display.amount, display.currency)}
    </p>
  );
}

function PriceSlotFallback() {
  return (
    <div
      className="mt-auto h-6 w-24 rounded bg-bg"
      aria-busy="true"
      data-testid="price-slot-loading"
    />
  );
}

export function PriceSlot({ variantIds }: PriceSlotProps) {
  return (
    <Suspense fallback={<PriceSlotFallback />}>
      <PriceSlotContent variantIds={variantIds} />
    </Suspense>
  );
}
