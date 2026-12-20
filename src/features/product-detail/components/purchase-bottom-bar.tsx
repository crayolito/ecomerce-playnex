import { formatCents } from "../../../lib/currency/money";
import type { PurchaseTotal } from "./purchase-box";

type PurchaseBottomBarProps = {
  total: PurchaseTotal | null;
  canContinue: boolean;
  /** Mismo CTA que la caja: agrega al carrito y navega (AC-SF-22). */
  onContinue: () => void;
};

/**
 * Barra fija mobile: CTA único con monto. Desktop usa el CTA dentro de
 * PurchaseBox (sticky aside). El contenido reserva padding inferior para que
 * la barra no lo tape.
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
      className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-bg px-4 py-3 lg:hidden"
      style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
    >
      <div className="mx-auto w-full max-w-6xl">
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
