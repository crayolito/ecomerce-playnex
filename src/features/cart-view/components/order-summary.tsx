import Link from "next/link";
import type { CartPromotion } from "../../../../data/cart-view.types";
import { formatCents } from "@/lib/currency/money";
import type { StoreCurrency } from "@/lib/currency/store-currency";
import type { CartTotals } from "../lib/cart-totals";

type OrderSummaryProps = {
  totals: CartTotals;
  itemCount: number;
  currency: StoreCurrency;
  promotion?: CartPromotion | null;
  checkoutDisabled: boolean;
  /** Si se pasa, el CTA es button (p. ej. selección de método de pago). */
  onCheckout?: () => void;
  /** Destino del Link cuando no hay onCheckout. Default: /checkout/pago. */
  checkoutHref?: string;
  /** Carrito: el total mostrado es estimate del cliente, no el del servidor. */
  estimated?: boolean;
};

const CTA_CLASS =
  "inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-action px-4 py-2.5 text-sm font-medium text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action";

const CTA_DISABLED_CLASS =
  "inline-flex min-h-11 w-full cursor-not-allowed items-center justify-center rounded-lg bg-action px-4 py-2.5 text-sm font-medium text-text opacity-40";

/**
 * Resumen del carrito — componente propio (no extender PriceBreakdown).
 */
export function OrderSummary({
  totals,
  itemCount,
  currency,
  promotion,
  checkoutDisabled,
  onCheckout,
  checkoutHref = "/checkout/pago",
  estimated = false,
}: OrderSummaryProps) {
  const productoLabel =
    itemCount === 1 ? "1 producto" : `${itemCount} productos`;

  return (
    <div
      data-testid="order-summary"
      className="rounded-2xl bg-surface p-3.5 shadow-elevate-md sm:p-4"
    >
      <div className="flex flex-col gap-4 sm:gap-5">
        <h2 className="text-base font-semibold text-text">
          Resumen del pedido
        </h2>

        <dl className="flex flex-col gap-2 text-sm">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">Subtotal ({productoLabel})</dt>
            <dd className="tabular-nums text-text">
              {formatCents(totals.subtotalCentavos, currency)}
            </dd>
          </div>

          {totals.showDiscount ? (
            <div className="flex items-center justify-between gap-3">
              <dt className="text-action-text">
                {promotion?.etiqueta?.trim() || "Descuento"}
              </dt>
              <dd className="tabular-nums text-action-text">
                −{formatCents(totals.descuentoCentavos, currency)}
              </dd>
            </div>
          ) : null}

          {totals.showFee ? (
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">Cargo de servicio</dt>
              <dd className="tabular-nums text-text">
                {formatCents(totals.feeCentavos, currency)}
              </dd>
            </div>
          ) : null}

          <div className="flex items-center justify-between gap-3 border-t border-bg pt-2">
            <dt className="font-semibold text-text">Total</dt>
            <dd className="font-semibold tabular-nums text-text">
              {formatCents(totals.totalCentavos, currency)}
            </dd>
          </div>
        </dl>

        {estimated ? (
          <p className="text-xs text-muted" data-testid="cart-estimated-note">
            Precio estimado. El total final se confirma en el checkout.
          </p>
        ) : null}

        <div className="hidden lg:block">
          {onCheckout ? (
            <button
              type="button"
              data-testid="cart-checkout-cta"
              disabled={checkoutDisabled}
              onClick={onCheckout}
              className={`${CTA_CLASS} disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100`}
            >
              Proceder al pago
            </button>
          ) : checkoutDisabled ? (
            <span
              data-testid="cart-checkout-cta"
              aria-disabled="true"
              className={CTA_DISABLED_CLASS}
            >
              Proceder al pago
            </span>
          ) : (
            <Link
              href={checkoutHref}
              data-testid="cart-checkout-cta"
              className={CTA_CLASS}
            >
              Proceder al pago
            </Link>
          )}
        </div>

        <p className="hidden items-center justify-center gap-1.5 text-xs text-muted lg:flex">
          <LockIcon />
          <span>Pago seguro y encriptado</span>
        </p>
      </div>
    </div>
  );
}

function LockIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}
