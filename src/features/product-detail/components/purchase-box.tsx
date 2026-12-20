import type {
  Product,
  RequiredField,
  Variant,
} from "../../../../data/product-detail.types";
import { formatCents, formatMoney, multiplyAmountByQuantity } from "../../../lib/currency/money";
import type { StoreCurrency } from "../../../lib/currency/store-currency";
import { PriceBreakdown } from "./price-breakdown";
import { QuantityStepper } from "./quantity-stepper";
import { RequiredFieldsForm } from "./required-fields-form";

type PurchaseBoxProps = {
  product: Product;
  selectedVariant: Variant | null;
  quantity: number;
  fieldValues: Record<string, string>;
  fieldTouched: Record<string, boolean>;
  /** CTA: agrega la línea al carrito y navega (AC-SF-22). */
  onContinue: () => void;
  onQuantityChange: (qty: number) => void;
  onFieldChange: (fieldId: string, value: string) => void;
  onFieldBlur: (fieldId: string) => void;
  /** Oculta el CTA desktop cuando el bottom bar mobile lo reemplaza en viewport angosto. */
  hideMobileCta?: boolean;
};

const CTA_CLASS =
  "inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-action px-4 py-2.5 text-sm font-medium text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100";

/** Campos del form: los de la variante elegida (input_schema) o, si no define, los del producto. */
export function fieldsForVariant(
  product: Product,
  variant: Variant | null,
): RequiredField[] {
  return variant?.requiredFields ?? product.requiredFields;
}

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
  onContinue,
  onQuantityChange,
  onFieldChange,
  onFieldBlur,
  hideMobileCta = true,
}: PurchaseBoxProps) {
  const fields = fieldsForVariant(product, selectedVariant);
  const canContinue = computePurchaseCanContinue(
    product,
    selectedVariant,
    fieldValues,
  );

  const stepperDisabled = !canSelectVariant(selectedVariant);
  const maxQuantity = selectedVariant?.maxQuantity;
  const unitPrice = selectedVariant?.price ?? null;
  const total = computePurchaseTotal(product, selectedVariant, quantity);
  const ctaLabel = total
    ? `Agregar al carrito · ${formatCents(total.cents, total.currency)}`
    : "Agregar al carrito";

  return (
    <div
      aria-label="Caja de compra"
      className="rounded-2xl bg-surface p-3.5 shadow-elevate-md sm:p-4"
    >
      <div className="flex flex-col gap-4 sm:gap-5">
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-semibold text-text">Resumen del pedido</h2>
          <p className="text-sm text-muted">
            {selectedVariant && unitPrice
              ? `${selectedVariant.name} · ${formatMoney(unitPrice.amount, unitPrice.currency)}`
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
          fields={fields}
          values={fieldValues}
          touched={fieldTouched}
          onChange={onFieldChange}
          onBlur={onFieldBlur}
        />

        <PriceBreakdown
          unitPrice={unitPrice}
          quantity={quantity}
          serviceFeeCentavos={product.serviceFeeCentavos}
        />

        <div className={hideMobileCta ? "hidden lg:block" : undefined}>
          <button
            type="button"
            onClick={onContinue}
            disabled={!canContinue}
            className={CTA_CLASS}
          >
            {ctaLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Una variante solo se compra si hay stock y el servidor pudo resolver su precio. */
function canSelectVariant(variant: Variant | null): variant is Variant {
  return variant !== null && variant.stock === "available" && variant.price !== null;
}

export function computePurchaseCanContinue(
  product: Product,
  selectedVariant: Variant | null,
  fieldValues: Record<string, string>,
): boolean {
  return (
    canSelectVariant(selectedVariant) &&
    requiredFieldsFilled(fieldsForVariant(product, selectedVariant), fieldValues)
  );
}

export type PurchaseTotal = { cents: number; currency: StoreCurrency };

export function computePurchaseTotal(
  product: Product,
  selectedVariant: Variant | null,
  quantity: number,
): PurchaseTotal | null {
  const unit = selectedVariant?.price ?? null;
  if (!unit) return null;
  const fee =
    typeof product.serviceFeeCentavos === "number"
      ? product.serviceFeeCentavos
      : 0;
  return {
    cents: multiplyAmountByQuantity(unit.amount, quantity) + fee,
    currency: unit.currency,
  };
}
