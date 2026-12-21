import type {
  Product,
  RequiredField,
  Variant,
} from "../../../../data/product-detail.types";
import { Button } from "@/components/ui/button";
import { formatCents, formatMoney, multiplyAmountByQuantity } from "../../../lib/currency/money";
import type { StoreCurrency } from "../../../lib/currency/store-currency";
import { PriceBreakdown } from "./price-breakdown";
import { QuantityStepper } from "./quantity-stepper";
import { RequiredFieldsForm, resolveRequiredFieldCopy } from "./required-fields-form";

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

/** Campos del form: los de la variante elegida (input_schema) o, si no define, los del producto. */
export function fieldsForVariant(
  product: Product,
  variant: Variant | null,
): RequiredField[] {
  return variant?.requiredFields ?? product.requiredFields;
}

function missingRequiredFields(
  fields: RequiredField[],
  values: Record<string, string>,
): RequiredField[] {
  return fields.filter(
    (field) => field.required && (values[field.id] ?? "").trim() === "",
  );
}

/**
 * Caja de compra (Panel, sin hover): cantidad, campos requeridos y CTA con
 * monto. Sin caja "Resumen del pedido" que repita lo que ya dice el CTA.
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
  const missingFields = missingRequiredFields(fields, fieldValues);
  const showMissingFieldsMessage =
    canSelectVariant(selectedVariant) && missingFields.length > 0;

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
      data-testid="purchase-box"
      className="rounded-lg border border-white/10 bg-surface p-4 shadow-elevate-sm sm:p-5"
    >
      <div className="flex flex-col gap-4 sm:gap-5">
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

        {showMissingFieldsMessage ? (
          <p
            role="status"
            data-testid="pdp-missing-required-fields"
            className="text-sm text-danger"
          >
            Completá los campos obligatorios para agregar al carrito:{" "}
            {missingFields
              .map((field) => resolveRequiredFieldCopy(field).label)
              .join(", ")}
            .
          </p>
        ) : null}

        <PriceBreakdown
          unitPrice={unitPrice}
          quantity={quantity}
          serviceFeeCentavos={product.serviceFeeCentavos}
        />

        <div className={hideMobileCta ? "hidden lg:block" : undefined}>
          <Button
            type="button"
            onClick={onContinue}
            disabled={!canContinue}
            className="w-full"
          >
            {ctaLabel}
          </Button>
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
    missingRequiredFields(fieldsForVariant(product, selectedVariant), fieldValues).length === 0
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
