"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatMoney } from "@/lib/currency/money";
import { checkoutErrorCopy } from "../lib/checkout-error-copy";
import type { OrderStateView, PaymentView } from "../lib/contract";
import { formatOrderExpiry } from "../lib/format-order-expiry";
import { useOrderStatus } from "../lib/use-order-status";
import { OrderStatusBanner } from "../../order-confirmation/components/order-status-banner";
import { CheckoutStepper } from "./checkout-stepper";
import { RepurchaseButton } from "./repurchase-button";

type OrderAccessPanelProps = {
  token: string;
  /** Estado de la orden leído en el RSC; el poll de 5 s lo refresca. */
  initial: OrderStateView;
};

const RETRYABLE = new Set(["pending_payment"]);

const METHOD_LABELS: Record<PaymentView["methodCode"], string> = {
  qr_bob: "QR Boliviano",
  wallet: "Saldo de la tienda",
  binance_pay: "Binance Pay",
};

const PAYMENT_STATUS_LABELS: Record<PaymentView["status"], string> = {
  created: "iniciado",
  pending: "pendiente",
  confirmed: "confirmado",
  failed: "falló",
  expired: "venció",
  mismatch: "monto no coincide",
};

/**
 * Estado del pedido + poll real cada 5 s (AC-SF-14/16) y reintento de pago (design §4.3).
 * El copy de cada estado sale de `order-status-copy.ts`; los errores, de `checkout-error-copy.ts`.
 */
export function OrderAccessPanel({ token, initial }: OrderAccessPanelProps) {
  const router = useRouter();
  const { data, errorCode, isStale } = useOrderStatus(token, initial);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  const { order, payment } = data;
  const retryBlocked = retryError === "ORDER_NOT_PAYABLE";
  // Un pago en revisión no se reintenta: evita un segundo cobro (AC-MON-15).
  const canRetry =
    RETRYABLE.has(order.status) &&
    payment !== null &&
    payment.status !== "mismatch" &&
    !retryBlocked;

  async function retryPayment() {
    if (!payment) return;
    setRetrying(true);
    setRetryError(null);
    try {
      const response = await fetch(
        `/api/orders/${encodeURIComponent(token)}/payment`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({ methodCode: payment.methodCode }),
        },
      );
      if (!response.ok) {
        const body = (await response.json()) as { code?: unknown };
        setRetryError(typeof body.code === "string" ? body.code : "UNKNOWN_ERROR");
        return;
      }
      const body = (await response.json()) as { data?: PaymentView };
      const next = body.data;
      if (next && next.checkoutUrl) {
        window.location.assign(next.checkoutUrl);
        return;
      }
      if (next && (next.methodCode === "qr_bob" || next.fixedQr !== null)) {
        router.push(`/checkout/pago/${encodeURIComponent(token)}/qr`);
        return;
      }
      // wallet u otro: el poll trae el estado nuevo.
      router.refresh();
    } catch {
      setRetryError("NETWORK_ERROR");
    } finally {
      setRetrying(false);
    }
  }

  return (
    <section
      data-testid="order-access-panel"
      data-status={order.status}
      className="flex flex-col gap-4"
    >
      <CheckoutStepper current={3} />
      <OrderStatusBanner status={order.status} />

      <div className="rounded-2xl bg-surface p-4 shadow-elevate-md sm:p-5">
        <h2 className="text-xl font-bold text-text">Pedido {order.publicCode}</h2>
        <dl className="mt-4 flex flex-col gap-2 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Total</dt>
            <dd className="tabular-nums text-text">
              {formatMoney(order.total, order.currency)}
            </dd>
          </div>
          {order.expiresAt ? (
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Vence</dt>
              <dd className="tabular-nums text-text">
                {formatOrderExpiry(order.expiresAt)}
              </dd>
            </div>
          ) : null}
          {payment ? (
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Pago</dt>
              <dd className="text-text">
                {METHOD_LABELS[payment.methodCode]} ·{" "}
                {PAYMENT_STATUS_LABELS[payment.status]}
              </dd>
            </div>
          ) : null}
        </dl>

        {canRetry ? (
          <button
            type="button"
            onClick={() => void retryPayment()}
            disabled={retrying}
            className="mt-4 inline-flex min-h-11 items-center justify-center rounded-xl bg-action px-4 text-sm font-semibold text-text transition-[filter] duration-150 ease-out hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:opacity-60"
          >
            {retrying ? "Reintentando…" : "Reintentar pago"}
          </button>
        ) : null}

        {order.status === "expired" ? <RepurchaseButton token={token} /> : null}

        {retryError ? (
          <div role="alert" className="mt-3 text-sm text-danger">
            <p className="font-semibold">{checkoutErrorCopy(retryError).title}</p>
            {checkoutErrorCopy(retryError).action ? (
              <p className="mt-0.5">{checkoutErrorCopy(retryError).action}</p>
            ) : null}
          </div>
        ) : null}

        {isStale ? (
          <p role="status" className="mt-3 text-xs text-warning">
            {checkoutErrorCopy(errorCode).title}. Reintentamos en unos segundos.
          </p>
        ) : (
          <p className="mt-3 text-xs text-muted">Actualización cada 5 s</p>
        )}
      </div>
    </section>
  );
}
