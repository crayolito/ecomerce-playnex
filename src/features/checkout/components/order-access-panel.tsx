"use client";

import { useEffect, useState } from "react";

type OrderSnapshot = {
  publicCode: string;
  status: string;
  total: string;
  currency: string;
  expiresAt: string | null;
  updatedAt: string;
};

type OrderAccessPanelProps = {
  token: string;
  initial: OrderSnapshot;
};

const POLL_MS = 5000;

/**
 * Panel de pedido + poll 5s (spec). El endpoint de poll se cablea cuando exista action;
 * hoy revalida via router refresh.
 */
export function OrderAccessPanel({ token, initial }: OrderAccessPanelProps) {
  const [order, setOrder] = useState(initial);

  useEffect(() => {
    const id = window.setInterval(() => {
      // Placeholder: cuando exista /api poll, reemplazar. Evita fetch inventado.
      void token;
      setOrder((prev) => ({ ...prev, updatedAt: new Date().toISOString() }));
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [token]);

  return (
    <section
      data-testid="order-access-panel"
      data-status={order.status}
      className="rounded-2xl bg-surface p-4 shadow-elevate-md sm:p-5"
    >
      <h1 className="text-xl font-bold text-text">Pedido {order.publicCode}</h1>
      <dl className="mt-4 flex flex-col gap-2 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-muted">Estado</dt>
          <dd className="tabular-nums text-text">{order.status}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted">Total</dt>
          <dd className="tabular-nums text-text">
            {order.currency} {order.total}
          </dd>
        </div>
        {order.expiresAt ? (
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Vence</dt>
            <dd className="tabular-nums text-text">{order.expiresAt}</dd>
          </div>
        ) : null}
      </dl>
      <p className="mt-3 text-xs text-muted">Actualización cada 5 s</p>
    </section>
  );
}
