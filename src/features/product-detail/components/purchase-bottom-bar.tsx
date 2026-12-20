import { formatCents } from "../../../lib/currency/money";
import type { PurchaseTotal } from "./purchase-box";
import { QuantityStepper } from "./quantity-stepper";

type PurchaseBottomBarProps = {
  total: PurchaseTotal | null;
  canContinue: boolean;
  /** Mismo CTA que la caja: agrega al carrito y navega (AC-SF-22). */
  onContinue: () => void;
  quantity?: number;
  maxQuantity?: number;
  stepperDisabled?: boolean;
  onQuantityChange?: (qty: number) => void;
};

/**
 * Barra fija mobile: stepper de cantidad + total actualizado + CTA único.
 * Desktop usa el CTA dentro de PurchaseBox (sticky aside). El contenido
 * reserva padding inferior para que la barra no lo tape.
 */
export function PurchaseBottomBar({
  total,
  canContinue,
  onContinue,
  quantity = 1,
  maxQuantity,
  stepperDisabled = false,
  onQuantityChange,
}: PurchaseBottomBarProps) {
  const totalLabel = total
    ? formatCents(total.cents, total.currency)
    : null;
  const ctaLabel = totalLabel
    ? `Agregar al carrito · ${totalLabel}`
    : "Agregar al carrito";
  return (
    <div
      data-testid="purchase-bottom-bar"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-bg px-4 py-3 lg:hidden"
      style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
    >
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <QuantityStepper
            value={quantity}
            min={1}
            max={maxQuantity}
            disabled={stepperDisabled}
            onChange={(next) => onQuantityChange?.(next)}
            compact
            labelId="purchase-bottom-qty-label"
          />
          <p
            data-testid="purchase-bottom-total"
            className="text-sm font-medium tabular-nums text-muted"
          >
            Total:{" "}
            <span className="text-base font-bold text-text">
              {totalLabel ?? "—"}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={onContinue}
          disabled={!canContinue}
          className="inline-flex min-h-12 w-full items-center justify-center rounded-md bg-action px-4 py-3 text-base font-semibold text-text transition-[filter] duration-150 ease-out hover:brightness-110 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100 motion-reduce:transition-none"
        >
          {ctaLabel}
        </button>
      </div>
    </div>
  );
}
