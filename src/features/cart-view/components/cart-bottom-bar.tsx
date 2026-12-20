import Link from "next/link";
import { buttonClassName } from "@/components/ui/button";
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
      className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-bg px-4 py-3 lg:hidden"
      style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
    >
      <div className="mx-auto flex w-full max-w-6xl items-center gap-3">
        <div className="min-w-0">
          <p className="text-caption text-muted">
            {estimated ? "Total estimado" : "Total"}
          </p>
          <p className="truncate text-lg font-bold tabular-nums text-text">
            {formatCents(totalCentavos, currency)}
          </p>
        </div>
        {onCheckout ? (
          <button
            type="button"
            data-testid="cart-checkout-cta-mobile"
            disabled={checkoutDisabled}
            onClick={onCheckout}
            className={buttonClassName("primary", "md", "flex-1")}
          >
            Proceder al pago
          </button>
        ) : checkoutDisabled ? (
          <span
            data-testid="cart-checkout-cta-mobile"
            aria-disabled="true"
            className={buttonClassName("primary", "md", "flex-1 cursor-not-allowed opacity-40")}
          >
            Proceder al pago
          </span>
        ) : (
          <Link
            href={checkoutHref}
            data-testid="cart-checkout-cta-mobile"
            className={buttonClassName("primary", "md", "flex-1")}
          >
            Proceder al pago
          </Link>
        )}
      </div>
    </div>
  );
}
