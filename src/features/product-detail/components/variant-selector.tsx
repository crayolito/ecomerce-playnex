import type { Variant } from "../../../../data/product-detail.types";
import { VariantCard } from "./variant-card";

type VariantSelectorProps = {
  variants: Variant[];
  selectedVariantId: string | null;
  onSelect: (variantId: string) => void;
};

function hasLongVariantNames(variants: Variant[]): boolean {
  return variants.some((variant) => variant.name.length > 18);
}

/**
 * "Elige tu paquete" (sin "1."): 2 columnas en móvil (1 si los nombres son
 * largos), 1 paquete ocupa todo el ancho. Desktop en 2 columnas.
 */
export function VariantSelector({
  variants,
  selectedVariantId,
  onSelect,
}: VariantSelectorProps) {
  if (variants.length === 0) return null;
  const single = variants.length === 1;
  const stacked = hasLongVariantNames(variants);

  return (
    <section aria-labelledby="variant-step-heading" className="flex flex-col gap-3">
      <h2 id="variant-step-heading" className="text-h3 font-semibold text-text">
        Elige tu paquete
      </h2>

      <div
        data-testid="variant-grid"
        className={[
          "grid gap-3",
          single || stacked ? "grid-cols-1" : "grid-cols-2",
        ].join(" ")}
      >
        {variants.map((variant) => (
          <VariantCard
            key={variant.id}
            variant={variant}
            selected={selectedVariantId === variant.id}
            onSelect={onSelect}
          />
        ))}
      </div>
    </section>
  );
}
