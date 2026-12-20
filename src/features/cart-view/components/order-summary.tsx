import Link from "next/link";
import type { CartPromotion } from "../../../../data/cart-view.types";
import { Button, buttonClassName } from "@/components/ui/button";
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
  /** Métodos de pago reales habilitados (tira informativa verificable). */
  acceptedMethods?: readonly string[];
};

/**
 * Resumen del carrito (Panel, sin hover): un solo CTA primario y datos
 * verificables de pago en lugar de claims genéricos.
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
  acceptedMethods = [],
}: OrderSummaryProps) {
  const productoLabel =
    itemCount === 1 ? "1 producto" : `${itemCount} productos`;

  return (
    <div
      data-testid="order-summary"
      className="rounded-lg border border-white/10 bg-surface p-4 shadow-elevate-sm sm:p-5"
    >
      <div className="flex flex-col gap-4 sm:gap-5">
        <h2 className="text-h3 font-semibold text-text">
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
              <dt className="text-text">
                {promotion?.etiqueta?.trim() || "Descuento"}
              </dt>
              <dd className="tabular-nums text-text">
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

          <div className="flex items-baseline justify-between gap-3 border-t border-white/10 pt-3">
            <dt className="font-semibold text-text">Total</dt>
            <dd className="text-price font-bold tabular-nums text-text">
              {formatCents(totals.totalCentavos, currency)}
            </dd>
          </div>
        </dl>

        {estimated ? (
          <p className="text-sm text-muted" data-testid="cart-estimated-note">
            Precio estimado. El total final se confirma en el checkout.
          </p>
        ) : null}

        <div className="hidden lg:block">
          {onCheckout ? (
            <Button
              type="button"
              data-testid="cart-checkout-cta"
              disabled={checkoutDisabled}
              onClick={onCheckout}
              className="w-full"
            >
              Proceder al pago
            </Button>
          ) : checkoutDisabled ? (
            <span
              data-testid="cart-checkout-cta"
              aria-disabled="true"
              className={buttonClassName("primary", "md", "w-full cursor-not-allowed opacity-40")}
            >
              Proceder al pago
            </span>
          ) : (
            <Link
              href={checkoutHref}
              data-testid="cart-checkout-cta"
              className={buttonClassName("primary", "md", "w-full")}
            >
              Proceder al pago
            </Link>
          )}
        </div>

        {acceptedMethods.length > 0 ? (
          <div className="hidden flex-col gap-1 lg:flex">
            <p className="text-sm text-muted">Métodos de pago aceptados</p>
            <ul data-testid="cart-accepted-methods" className="flex flex-wrap gap-x-3 gap-y-1 text-sm font-medium text-text">
              {acceptedMethods.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}
