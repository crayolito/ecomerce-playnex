import Link from "next/link";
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
  pedidoHref: string;
  onQuantityChange: (qty: number) => void;
  onFieldChange: (fieldId: string, value: string) => void;
  onFieldBlur: (fieldId: string) => void;
  /** Oculta el CTA desktop cuando el bottom bar mobile lo reemplaza en viewport angosto. */
  hideMobileCta?: boolean;
};

const CTA_CLASS =
  "inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-action px-4 py-2.5 text-sm font-medium text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100";

function requiredFieldsFilled(
  fields: RequiredField[],
  values: Record<string, string>,
): boolean {
  return fields
    .filter((field) => field.required)
    .every((field) => (values[field.id] ?? "").trim() !== "");
}

/**
 * Contenido de la caja de compra.
 * Sticky vive en el <aside> del layout padre (lg+).
 * En mobile el CTA vive en PurchaseBottomBar.
 */
export function PurchaseBox({
  product,
  selectedVariant,
  quantity,
  fieldValues,
  fieldTouched,
  pedidoHref,
  onQuantityChange,
  onFieldChange,
  onFieldBlur,
  hideMobileCta = true,
}: PurchaseBoxProps) {
  const variantAvailable =
    selectedVariant !== null && selectedVariant.stock === "available";

  const canContinue =
    variantAvailable &&
    requiredFieldsFilled(product.requiredFields, fieldValues);

  const stepperDisabled = !variantAvailable;
  const maxQuantity = selectedVariant?.maxQuantity;
  const unitEffective = selectedVariant
    ? effectiveUnitPriceCentavos(
        selectedVariant.precioCentavos,
        product.promotion,
      )
    : null;

  return (
    <div
      aria-label="Caja de compra"
      className="rounded-2xl bg-surface p-3.5 shadow-elevate-md sm:p-4"
    >
      <div className="flex flex-col gap-4 sm:gap-5">
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-semibold text-text">Resumen del pedido</h2>
          <p className="text-sm text-muted">
            {selectedVariant && unitEffective !== null
              ? `${selectedVariant.name} · ${formatVariantPrice(unitEffective)}`
              : "Elegí una variante para continuar"}
          </p>
        </div>

        <QuantityStepper
          value={quantity}
          min={1}
          max={maxQuantity}
          disabled={stepperDisabled}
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

        <div className={hideMobileCta ? "hidden lg:block" : undefined}>
          {canContinue ? (
            <Link href={pedidoHref} className={CTA_CLASS}>
              Continuar
            </Link>
          ) : (
            <button type="button" disabled className={CTA_CLASS}>
              Continuar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function computePurchaseCanContinue(
  product: Product,
  selectedVariant: Variant | null,
  fieldValues: Record<string, string>,
): boolean {
  const variantAvailable =
    selectedVariant !== null && selectedVariant.stock === "available";
  return (
    variantAvailable &&
    requiredFieldsFilled(product.requiredFields, fieldValues)
  );
}

export function computePurchaseTotalCentavos(
  product: Product,
  selectedVariant: Variant | null,
  quantity: number,
): number | null {
  if (!selectedVariant) return null;
  const unit = effectiveUnitPriceCentavos(
    selectedVariant.precioCentavos,
    product.promotion,
  );
  const fee =
    typeof product.serviceFeeCentavos === "number"
      ? product.serviceFeeCentavos
      : 0;
  return unit * quantity + fee;
}
