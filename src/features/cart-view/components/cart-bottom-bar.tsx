import Link from "next/link";
import { formatCents } from "@/lib/currency/money";
import type { StoreCurrency } from "@/lib/currency/store-currency";

type CartBottomBarProps = {
  totalCentavos: number;
  currency: StoreCurrency;
  checkoutDisabled: boolean;
  /** Si se pasa, el CTA es button (p. ej. selección de método de pago). */
  onCheckout?: () => void;
  /** Destino del Link cuando no hay onCheckout. Default: /checkout/pago. */
  checkoutHref?: string;
  /** Carrito: el importe es estimate del cliente, no el del servidor. */
  estimated?: boolean;
};

const CTA_CLASS =
  "inline-flex min-h-11 flex-1 items-center justify-center rounded-lg bg-action px-4 py-2.5 text-sm font-medium text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100";

/**
 * Barra fija mobile: total + CTA de pago.
 * Desktop usa el CTA dentro de OrderSummary (sticky aside).
 */
export function CartBottomBar({
  totalCentavos,
  currency,
  checkoutDisabled,
  onCheckout,
  checkoutHref = "/checkout/pago",
  estimated = false,
}: CartBottomBarProps) {
  return (
    <div
      data-testid="cart-bottom-bar"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-surface bg-surface/95 px-4 py-3 backdrop-blur-sm lg:hidden"
      style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
    >
      <div className="mx-auto flex w-full max-w-6xl items-center gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted">
            {estimated ? "Total estimado" : "Total"}
          </p>
          <p className="truncate text-base font-semibold tabular-nums text-text">
            {formatCents(totalCentavos, currency)}
          </p>
        </div>
        {onCheckout ? (
          <button
            type="button"
            data-testid="cart-checkout-cta-mobile"
            disabled={checkoutDisabled}
            onClick={onCheckout}
            className={CTA_CLASS}
          >
            Proceder al pago
          </button>
        ) : checkoutDisabled ? (
          <span
            data-testid="cart-checkout-cta-mobile"
            aria-disabled="true"
            className={`${CTA_CLASS} cursor-not-allowed opacity-40 hover:brightness-100`}
          >
            Proceder al pago
          </span>
        ) : (
          <Link
            href={checkoutHref}
            data-testid="cart-checkout-cta-mobile"
            className={CTA_CLASS}
          >
            Proceder al pago
          </Link>
        )}
      </div>
    </div>
  );
}
