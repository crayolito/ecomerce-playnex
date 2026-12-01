import type {
  Product,
  RequiredField,
  Variant,
} from "../../../../data/product-detail.types";
import { formatVariantPrice } from "../lib/format-variant-price";
import { effectiveUnitPriceCentavos } from "../lib/promotion-price";
import { PriceBreakdown } from "./price-breakdown";
import { QuantityStepper } from "./quantity-stepper";
import { RequiredFieldsForm } from "./required-fields-form";

type PurchaseBoxProps = {
  product: Product;
  selectedVariant: Variant | null;
  quantity: number;
  fieldValues: Record<string, string>;
  fieldTouched: Record<string, boolean>;
  onQuantityChange: (qty: number) => void;
  onFieldChange: (fieldId: string, value: string) => void;
  onFieldBlur: (fieldId: string) => void;
  /** Dispara el flujo mock de Continuar (status modal en el padre). */
  onContinue: () => void;
};

function requiredFieldsFilled(
  fields: RequiredField[],
  values: Record<string, string>,
): boolean {
  return fields
    .filter((field) => field.required)
    .every((field) => (values[field.id] ?? "").trim() !== "");
}

export function PurchaseBox({
  product,
  selectedVariant,
  quantity,
  fieldValues,
  fieldTouched,
  onQuantityChange,
  onFieldChange,
  onFieldBlur,
  onContinue,
}: PurchaseBoxProps) {
  const canContinue =
    selectedVariant !== null &&
    requiredFieldsFilled(product.requiredFields, fieldValues);

  const maxQuantity = selectedVariant?.maxQuantity;
  const unitEffective = selectedVariant
    ? effectiveUnitPriceCentavos(
        selectedVariant.precioCentavos,
        product.promotion,
      )
    : null;

  return (
    <aside
      aria-label="Caja de compra"
      className="rounded-2xl border border-surface bg-surface p-4 lg:sticky lg:top-24"
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-semibold text-text">Resumen del pedido</h2>
          <p className="text-sm text-muted">
            {selectedVariant && unitEffective !== null
              ? `${selectedVariant.name} · ${formatVariantPrice(unitEffective)}`
              : "Elegí un precio para continuar"}
          </p>
        </div>

        <QuantityStepper
          value={quantity}
          min={1}
          max={maxQuantity}
          onChange={onQuantityChange}
        />

        <RequiredFieldsForm
          fields={product.requiredFields}
          values={fieldValues}
          touched={fieldTouched}
          onChange={onFieldChange}
          onBlur={onFieldBlur}
        />

        <PriceBreakdown
          unitPriceCentavos={unitEffective}
          quantity={quantity}
          serviceFeeCentavos={product.serviceFeeCentavos}
        />

        {/* CTA mock: abre StatusModal en el padre (sin checkout real). */}
        <button
          type="button"
          disabled={!canContinue}
          onClick={() => {
            if (canContinue) onContinue();
          }}
          className="min-h-11 w-full rounded-lg bg-action px-4 py-2.5 text-sm font-medium text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100"
        >
          Continuar
        </button>
      </div>
    </aside>
  );
}
