import Link from "next/link";
import type { OrderConfirmation } from "../../../../data/order-confirmation.types";
import { CredentialsSection } from "./credentials-section";
import { OrderActions } from "./order-actions";
import { OrderInfoBar } from "./order-info-bar";
import { StatusBanner } from "./status-banner";
import { UsageChecklist } from "./usage-checklist";

type OrderConfirmationViewProps = {
  order: OrderConfirmation;
  usageTips: string[];
};

/** Shell de presentación (Server Component). Solo CredentialsSection es client. */
export function OrderConfirmationView({
  order,
  usageTips,
}: OrderConfirmationViewProps) {
  return (
    <div
      data-testid="order-confirmation"
      data-order-id={order.id}
      className="relative mx-auto flex w-full max-w-3xl flex-col gap-5 sm:gap-6"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-36"
        style={{
          backgroundImage:
            "radial-gradient(ellipse 75% 90% at 10% 0%, color-mix(in srgb, var(--color-brand) 30%, transparent), transparent 70%), radial-gradient(ellipse 50% 70% at 95% 10%, color-mix(in srgb, var(--color-action) 18%, transparent), transparent 65%)",
        }}
      />

      <nav
        data-testid="order-breadcrumb"
        aria-label="Miga de pan"
        className="relative z-10 text-sm text-muted"
      >
        <ol className="flex flex-wrap items-center gap-2">
          <li>
            <Link
              href="/"
              className="transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              Inicio
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li>
            <Link
              href="/cuenta/ordenes"
              className="transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              Mis compras
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li className="font-medium text-text" aria-current="page">
            Detalle del pedido
          </li>
        </ol>
      </nav>

      <div className="relative z-10 flex flex-col gap-5 sm:gap-6">
        <StatusBanner status={order.status} />
        <OrderInfoBar order={order} />
        <CredentialsSection items={order.items} />
        <UsageChecklist tips={usageTips} />
        <OrderActions orderNumero={order.numero} />
      </div>
    </div>
  );
}
