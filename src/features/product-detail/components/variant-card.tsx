import type { Variant } from "../../../../data/product-detail.types";
import { formatMoney } from "../../../lib/currency/money";
import { priceErrorCopy } from "../lib/catalog-error-copy";

type VariantCardProps = {
  variant: Variant;
  selected: boolean;
  onSelect: (variantId: string) => void;
};

export function VariantCard({
  variant,
  selected,
  onSelect,
}: VariantCardProps) {
  const isOutOfStock = variant.stock === "out_of_stock";
  const price = variant.price;
  // Sin precio resuelto no se puede elegir: el servidor es el único que fija el importe.
  const isUnselectable = isOutOfStock || price === null;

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
      disabled={isUnselectable}
      aria-pressed={selected && !isUnselectable}
      onClick={() => {
        if (!isUnselectable) onSelect(variant.id);
      }}
      className={[
        "flex min-h-16 w-full flex-col items-start justify-center gap-1 rounded-xl border px-3 py-3 text-left transition-[filter,border-color,background-color,box-shadow,transform] duration-150 ease-out",
        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
        isUnselectable
          ? "cursor-not-allowed border-surface bg-surface/60 text-muted opacity-50"
          : selected
            ? "elevate-interactive border-action bg-surface text-text shadow-elevate-sm"
            : "elevate-interactive border-surface bg-surface text-text hover:brightness-125 active:brightness-90",
      ].join(" ")}
    >
      <span className="flex w-full items-center justify-between gap-2">
        <span className="text-sm font-semibold">{variant.name}</span>
        {selected && !isUnselectable ? (
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0 text-action-text"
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
      ) : price ? (
        <span className="text-xs tabular-nums text-muted">
          {formatMoney(price.amount, price.currency)}
        </span>
      ) : (
        <span className="text-xs text-muted">
          {priceErrorCopy(variant.priceErrorCode)}
        </span>
      )}
    </button>
  );
}
