import type { Variant } from "../../../../data/product-detail.types";
import { formatMoney } from "../../../lib/currency/money";
import { priceErrorCopy } from "../lib/catalog-error-copy";

type VariantCardProps = {
  variant: Variant;
  selected: boolean;
  onSelect: (variantId: string) => void;
};

/**
 * Paquete/variante (dirección de arte → §5 Selección): el elegido es bloque
 * brand sólido con texto blanco; el resto, Card navegable con borde neutro.
 * Precio grande tabular.
 */
export function VariantCard({
  variant,
  selected,
  onSelect,
}: VariantCardProps) {
  const isOutOfStock = variant.stock === "out_of_stock";
  const price = variant.price;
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
      data-state={isOutOfStock ? "out-of-stock" : selected ? "selected" : "default"}
      disabled={isUnselectable}
      aria-pressed={selected && !isUnselectable}
      onClick={() => {
        if (!isUnselectable) onSelect(variant.id);
      }}
      className={[
        "flex min-h-20 w-full flex-col items-start justify-center gap-1 rounded-md border px-3 py-3 text-left transition-[border-color,background-color,filter] duration-150 ease-out motion-reduce:transition-none",
        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
        isUnselectable
          ? "cursor-not-allowed border-white/10 bg-surface text-muted opacity-50"
          : selected
            ? "border-brand bg-brand text-text"
            : "border-white/15 bg-surface text-text hover:border-white/40",
      ].join(" ")}
    >
      <span className="text-sm font-semibold leading-snug">{variant.name}</span>
      {isOutOfStock ? (
        <span className="text-xs font-medium text-muted">Agotado</span>
      ) : price ? (
        <span
          data-testid="variant-price"
          className="text-lg font-bold leading-none tabular-nums"
        >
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
