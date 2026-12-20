import { formatCents } from "../../../lib/currency/money";
import type { PurchaseTotal } from "./purchase-box";

type PurchaseBottomBarProps = {
  total: PurchaseTotal | null;
  canContinue: boolean;
  /** Mismo CTA que la caja: agrega al carrito y navega (AC-SF-22). */
  onContinue: () => void;
};

const CTA_CLASS =
  "inline-flex min-h-11 flex-1 items-center justify-center rounded-lg bg-action px-4 py-2.5 text-sm font-medium text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100";

/**
 * Barra fija mobile: total + Continuar.
 * Desktop usa el CTA dentro de PurchaseBox (sticky aside).
 */
export function PurchaseBottomBar({
  total,
  canContinue,
  onContinue,
}: PurchaseBottomBarProps) {
  const ctaLabel = total
    ? `Agregar al carrito · ${formatCents(total.cents, total.currency)}`
    : "Agregar al carrito";
  return (
    <div
      data-testid="purchase-bottom-bar"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-surface bg-surface/95 px-4 py-3 backdrop-blur-sm lg:hidden"
      style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
    >
      <div className="mx-auto flex w-full max-w-6xl items-center gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted">Total</p>
          <p className="truncate text-base font-semibold tabular-nums text-text">
            {total ? formatCents(total.cents, total.currency) : "—"}
          </p>
        </div>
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
  );
}
