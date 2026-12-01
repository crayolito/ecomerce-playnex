import type {
  Promotion,
  Variant,
} from "../../../../data/product-detail.types";
import { VariantCard } from "./variant-card";

type VariantSelectorProps = {
  variants: Variant[];
  selectedVariantId: string | null;
  onSelect: (variantId: string) => void;
  promotion?: Promotion | null;
};

export function VariantSelector({
  variants,
  selectedVariantId,
  onSelect,
  promotion,
}: VariantSelectorProps) {
  return (
    <section aria-labelledby="variant-step-heading" className="flex flex-col gap-4">
      <h2 id="variant-step-heading" className="text-base font-semibold text-text">
        1. Selecciona tu variante
      </h2>

      <div className="grid grid-cols-3 gap-3">
        {variants.map((variant) => (
          <VariantCard
            key={variant.id}
            variant={variant}
            selected={selectedVariantId === variant.id}
            onSelect={onSelect}
            promotion={promotion}
          />
        ))}
      </div>
    </section>
  );
}
