import type {
  Promotion,
  Variant,
} from "../../../../data/product-detail.types";
import { formatVariantPrice } from "../lib/format-variant-price";
import {
  effectiveUnitPriceCentavos,
  isPromotionActive,
} from "../lib/promotion-price";

type VariantCardProps = {
  variant: Variant;
  selected: boolean;
  onSelect: (variantId: string) => void;
  promotion?: Promotion | null;
};

export function VariantCard({
  variant,
  selected,
  onSelect,
  promotion,
}: VariantCardProps) {
  const isOutOfStock = variant.stock === "out_of_stock";
  const promoOn = isPromotionActive(promotion);
  const listPrice = variant.precioCentavos;
  const salePrice = effectiveUnitPriceCentavos(listPrice, promotion);

  const testId = isOutOfStock
    ? "variant-card-out-of-stock"
    : selected
      ? "variant-card-selected"
      : "variant-card-default";

  return (
    <button
      type="button"
      data-testid={testId}
      data-variant-id={variant.id}
      data-state={
        isOutOfStock ? "out-of-stock" : selected ? "selected" : "default"
      }
      disabled={isOutOfStock}
      aria-pressed={selected && !isOutOfStock}
      onClick={() => {
        if (!isOutOfStock) onSelect(variant.id);
      }}
      className={[
        "flex min-h-16 w-full flex-col items-start justify-center gap-1 rounded-xl border px-3 py-3 text-left transition-[filter,border-color,background-color,box-shadow,transform] duration-150 ease-out",
        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
        isOutOfStock
          ? "cursor-not-allowed border-surface bg-surface/60 text-muted opacity-50"
          : selected
            ? "elevate-interactive border-action bg-surface text-text shadow-elevate-sm"
            : "elevate-interactive border-surface bg-surface text-text hover:brightness-125 active:brightness-90",
      ].join(" ")}
    >
      <span className="flex w-full items-center justify-between gap-2">
        <span className="text-sm font-semibold">{variant.name}</span>
        {selected && !isOutOfStock ? (
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0 text-action"
            aria-hidden="true"
          >
            <path d="M5 12l5 5L20 7" />
          </svg>
        ) : null}
      </span>

      {isOutOfStock ? (
        <span className="rounded bg-muted/20 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted">
          Agotado
        </span>
      ) : promoOn ? (
        <span className="flex flex-wrap items-baseline gap-1.5">
          <span className="text-xs tabular-nums text-muted line-through">
            {formatVariantPrice(listPrice)}
          </span>
          <span className="text-sm font-medium tabular-nums text-text">
            {formatVariantPrice(salePrice)}
          </span>
        </span>
      ) : (
        <span className="text-xs tabular-nums text-muted">
          {formatVariantPrice(listPrice)}
        </span>
      )}
    </button>
  );
}
