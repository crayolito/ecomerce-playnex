import type { OrderConfirmation } from "../../../../data/order-confirmation.types";
import { AccountProductLogo } from "@/features/account/components/account-product-logo";
import { StatusBadge } from "@/features/account/components/status-badge";
import {
  BadgeCheckIcon,
  BadgeClockIcon,
} from "@/features/account/components/status-badge-icons";
import { formatAccountDate } from "@/features/account/lib/format-account-date";
import { formatVariantPrice } from "@/features/product-detail/lib/format-variant-price";
import type { StoreCurrency } from "@/lib/currency/store-currency";
import { orderStatusBadgeLabel } from "../lib/order-status";

type OrderInfoBarProps = {
  order: OrderConfirmation;
  /** Los fixtures de confirmación están en centavos USD; conserva la unidad previa. */
  currency?: StoreCurrency;
};

export function OrderInfoBar({ order, currency = "USD" }: OrderInfoBarProps) {
  const isMulti = order.items.length > 1;
  const primary = order.items[0];
  const title = isMulti ? "Pedido múltiple" : primary.productName;
  const logoUrl = isMulti ? primary.logoUrl : primary.logoUrl;
  const isAuto = order.status === "pagado_automatico";

  return (
    <section
      data-testid="order-info-bar"
      aria-label="Resumen del pedido"
      className="flex flex-col gap-4 rounded-2xl border border-surface bg-surface p-4 shadow-elevate-sm sm:flex-row sm:items-center sm:gap-5 sm:p-5"
    >
      <AccountProductLogo src={logoUrl} alt={title} />

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="min-w-0 break-words text-base font-semibold text-text sm:text-lg">
            {title}
          </h2>
          <StatusBadge
            label={orderStatusBadgeLabel(order.status)}
            tone={isAuto ? "success" : "warning"}
            icon={isAuto ? <BadgeCheckIcon /> : <BadgeClockIcon />}
            testId="order-status-badge"
          />
        </div>

        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
          <div className="flex gap-1.5">
            <dt>N°</dt>
            <dd className="font-medium text-text tabular-nums">{order.numero}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt>Compra</dt>
            <dd className="text-text tabular-nums">
              {formatAccountDate(order.purchasedAt)}
            </dd>
          </div>
          <div className="flex gap-1.5">
            <dt>Método</dt>
            <dd className="text-text">{order.paymentMethod}</dd>
          </div>
        </dl>
      </div>

      {isMulti ? (
        <div className="shrink-0 text-left sm:text-right">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">
            Total
          </p>
          <p
            data-testid="order-total"
            className="mt-0.5 text-lg font-semibold tabular-nums text-text"
          >
            {formatVariantPrice(order.totalCents, currency)}
          </p>
        </div>
      ) : null}
    </section>
  );
}
