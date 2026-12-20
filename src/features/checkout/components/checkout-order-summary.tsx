import { formatCents } from "@/lib/currency/money";
import type { StoreCurrency } from "@/lib/currency/store-currency";

type CheckoutOrderSummaryProps = {
  subtotalCentavos: number;
  discountCentavos: number;
  itemCount: number;
  currency: StoreCurrency;
};

/**
 * Resumen de checkout — propio (no extender OrderSummary del carrito ni PriceBreakdown).
 * Descuento en text-success cuando aplica.
 */
export function CheckoutOrderSummary({
  subtotalCentavos,
  discountCentavos,
  itemCount,
  currency,
}: CheckoutOrderSummaryProps) {
  const showDiscount = discountCentavos > 0;
  const totalCentavos = subtotalCentavos - discountCentavos;
  const productoLabel =
    itemCount === 1 ? "1 producto" : `${itemCount} productos`;

  return (
    <section
      data-testid="checkout-order-summary"
      className="rounded-lg border border-white/10 bg-surface p-4 shadow-elevate-sm sm:p-5"
    >
      <h2 className="text-h3 font-semibold text-text">Resumen del pedido</h2>
      <dl className="mt-4 flex flex-col gap-2 text-sm">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-muted">Subtotal ({productoLabel})</dt>
          <dd className="tabular-nums text-text">
            {formatCents(subtotalCentavos, currency)}
          </dd>
        </div>

        {showDiscount ? (
          <div className="flex items-center justify-between gap-3">
            <dt className="text-success">Descuento</dt>
            <dd className="tabular-nums text-success">
              −{formatCents(discountCentavos, currency)}
            </dd>
          </div>
        ) : null}

        <div className="flex items-baseline justify-between gap-3 border-t border-white/10 pt-3">
          <dt className="font-semibold text-text">Total</dt>
          <dd className="text-price font-bold tabular-nums text-text">
            {formatCents(totalCentavos, currency)}
          </dd>
        </div>
      </dl>
    </section>
  );
}
