import type { Variant } from "../../../../data/product-detail.types";
import { formatMoney } from "../../../lib/currency/money";
import { priceErrorCopy } from "../lib/catalog-error-copy";

/** Takes the selector's place so price and availability stay near the top, on mobile too. */
export function HiddenVariantSummary({ variant }: { variant: Variant }) {
  const inStock = variant.stock === "available";
  return (
    <div
      data-testid="hidden-variant-summary"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-surface p-4 shadow-elevate-sm sm:p-5"
    >
      {variant.price ? (
        <span data-testid="hidden-variant-price" className="text-price font-bold tabular-nums text-text">
          {formatMoney(variant.price.amount, variant.price.currency)}
        </span>
      ) : (
        <span className="text-sm text-muted">{priceErrorCopy(variant.priceErrorCode)}</span>
      )}
      <span className={`text-sm font-medium ${inStock ? "text-success" : "text-muted"}`}>
        {inStock ? "En stock" : "Agotado"}
      </span>
    </div>
  );
}
