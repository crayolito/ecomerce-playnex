"use client";

import { Suspense } from "react";
import type { AccountOrder } from "../../../../data/account.types";
import { toast } from "@/components/toast";
import {
  orderEstadoLabel,
  orderTipoLabel,
} from "../lib/account-labels";
import { formatAccountDate } from "../lib/format-account-date";
import { ACCOUNT_SECONDARY_CTA_CLASS } from "../lib/account-ui";
import { AccountProductLogo } from "./account-product-logo";
import { StatusBadge } from "./status-badge";
import {
  BadgeCheckIcon,
  BadgeDotIcon,
  BadgeXIcon,
} from "./status-badge-icons";
import { SubscriptionRenewalBar, SubscriptionRenewalBarSkeleton } from "./subscription-renewal-bar";

type OrderListItemProps = {
  order: AccountOrder;
};

export function OrderListItem({ order }: OrderListItemProps) {
  const showCutoff =
    order.tipo === "suscripcion_digital" && Boolean(order.fechaCorte);
  const canRenew =
    order.tipo === "suscripcion_digital" && order.estado === "activa";

  return (
    <article
      data-testid="order-list-item"
      data-order-id={order.id}
      className="elevate-interactive flex flex-col gap-4 rounded-2xl border border-surface bg-surface p-4 sm:flex-row sm:items-center sm:gap-5"
    >
      <AccountProductLogo src={order.logoUrl} alt={order.producto} />

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="min-w-0 break-words text-base font-semibold text-text">
            {order.producto}
          </h2>
          <span className="rounded-md border border-surface bg-bg px-2 py-0.5 text-xs font-medium text-muted">
            {orderTipoLabel(order.tipo)}
          </span>
          <OrderEstadoBadge estado={order.estado} />
        </div>

        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
          <div className="flex gap-1.5">
            <dt>Inicio</dt>
            <dd className="text-text tabular-nums">
              {formatAccountDate(order.fechaInicio)}
            </dd>
          </div>
          {showCutoff && order.fechaCorte ? (
            <div className="flex gap-1.5">
              <dt>Corte / renovación</dt>
              <dd className="text-text tabular-nums">
                {formatAccountDate(order.fechaCorte)}
              </dd>
            </div>
          ) : null}
        </dl>

        {showCutoff && order.fechaCorte ? (
          <Suspense fallback={<SubscriptionRenewalBarSkeleton />}>
            <SubscriptionRenewalBar
              fechaInicio={order.fechaInicio}
              fechaCorte={order.fechaCorte}
            />
          </Suspense>
        ) : null}
      </div>

      {canRenew ? (
        <button
          type="button"
          className={`${ACCOUNT_SECONDARY_CTA_CLASS} w-fit shrink-0 self-start sm:self-center`}
          data-testid={`order-renew-${order.id}`}
          onClick={() => toast.success("Solicitud de renovación enviada")}
        >
          Renovar
        </button>
      ) : null}
    </article>
  );
}

function OrderEstadoBadge({ estado }: { estado: AccountOrder["estado"] }) {
  if (estado === "activa") {
    return (
      <StatusBadge
        label={orderEstadoLabel(estado)}
        tone="success"
        icon={<BadgeDotIcon />}
      />
    );
  }
  if (estado === "completada") {
    return (
      <StatusBadge
        label={orderEstadoLabel(estado)}
        tone="action"
        icon={<BadgeCheckIcon />}
      />
    );
  }
  return (
    <StatusBadge
      label={orderEstadoLabel(estado)}
      tone="danger"
      icon={<BadgeXIcon />}
    />
  );
}
