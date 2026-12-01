"use client";

import { useMemo, useState } from "react";
import type { AccountOrder } from "../../../../data/account.types";
import { ACCOUNT_PAGE_CLASS } from "../lib/account-ui";
import { EmptyOrdersIllustration } from "./account-empty-illustrations";
import { AccountEmptyState } from "./account-empty-state";
import { OrderListItem } from "./order-list-item";

type OrdersTab = "todas" | "pendientes" | "completadas" | "canceladas";

type AccountOrdersProps = {
  orders: AccountOrder[];
};

const TABS: { id: OrdersTab; label: string }[] = [
  { id: "todas", label: "Todas" },
  { id: "pendientes", label: "Pendientes" },
  { id: "completadas", label: "Completadas" },
  { id: "canceladas", label: "Canceladas" },
];

function matchesTab(order: AccountOrder, tab: OrdersTab): boolean {
  if (tab === "todas") return true;
  if (tab === "pendientes") return order.estado === "activa";
  if (tab === "completadas") return order.estado === "completada";
  return order.estado === "cancelada";
}

export function AccountOrders({ orders }: AccountOrdersProps) {
  const [tab, setTab] = useState<OrdersTab>("todas");

  const filtered = useMemo(
    () => orders.filter((order) => matchesTab(order, tab)),
    [orders, tab],
  );

  return (
    <main data-testid="account-orders" className={ACCOUNT_PAGE_CLASS}>
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Mis Órdenes
        </h1>
        <p className="max-w-xl text-sm text-muted sm:text-base">
          Seguimiento de compras, suscripciones y renovaciones.
        </p>
      </header>

      <div
        role="tablist"
        aria-label="Filtrar órdenes"
        className="flex flex-wrap gap-2"
      >
        {TABS.map((item) => {
          const selected = item.id === tab;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={selected}
              data-testid={`orders-tab-${item.id}`}
              onClick={() => setTab(item.id)}
              className={[
                "inline-flex min-h-11 items-center justify-center rounded-lg px-4 py-2 text-sm font-medium transition-[filter,background-color,color] duration-150 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
                selected
                  ? "bg-action text-text"
                  : "bg-surface text-muted hover:brightness-125 hover:text-text active:brightness-90",
              ].join(" ")}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <AccountEmptyState
          testId="orders-empty"
          title="No tienes órdenes todavía"
          body="Cuando completes una compra, aparecerá en esta lista."
          illustration={<EmptyOrdersIllustration className="h-16 w-16 sm:h-20 sm:w-20" />}
          ctaLabel="Explorar catálogo"
          ctaHref="/catalogo"
          ctaTestId="orders-empty-cta"
        />
      ) : (
        <ul className="flex flex-col gap-3 sm:gap-4" data-testid="orders-list">
          {filtered.map((order) => (
            <li key={order.id}>
              <OrderListItem order={order} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
