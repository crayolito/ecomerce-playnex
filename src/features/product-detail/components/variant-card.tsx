import type { Variant } from "../../../../data/product-detail.types";
import { formatVariant } from "../lib/format-variant-price";

type VariantCardProps = {
  variant: Variant;
  selected: boolean;
  onSelect: (variantId: string) => void;
};

export function VariantCard({ variant, selected, onSelect }: VariantCardProps) {
  const isOutOfStock = variant.stock === "out_of_stock";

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
        "flex min-h-16 w-full flex-col items-start justify-center gap-1 rounded-xl border px-3 py-3 text-left transition-[filter,border-color,background-color] duration-150 ease-out",
        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
        isOutOfStock
          ? "cursor-not-allowed border-surface bg-surface/60 text-muted opacity-50"
          : selected
            ? "border-action bg-surface text-text"
            : "border-surface bg-surface text-text hover:brightness-125 active:brightness-90",
      ].join(" ")}
    >
      <span className="text-sm font-semibold">{variant.name}</span>
      <span className="text-xs tabular-nums text-muted">
        {isOutOfStock ? "Agotado" : formatVariant(variant)}
      </span>
    </button>
  );
}
