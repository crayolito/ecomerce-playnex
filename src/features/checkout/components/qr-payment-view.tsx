"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { StoreCurrency } from "@/lib/currency/store-currency";
import {
  computeRemainingSeconds,
  isPaymentExpired,
} from "../../order-confirmation/lib/expiry-countdown";
import type { FixedQrView, PaymentStatus, PaymentView } from "../lib/contract";
import { checkoutErrorCopy } from "../lib/checkout-error-copy";
import { clearPendingOrderIfToken } from "../lib/pending-order-storage";
import { startQrOrderWatcher } from "../lib/qr-order-watcher";
import { CheckoutStepper } from "./checkout-stepper";
import { PaymentDetails } from "./payment-details";
import { QrCodeDisplay } from "./qr-code-display";
import { RepurchaseButton } from "./repurchase-button";

type QrPaymentViewProps = {
  token: string;
  amount: string;
  currency: StoreCurrency;
  publicCode: string;
  paymentId: string;
  displayPayload: string;
  /** QR fijo estático (U7): `binance_pay` en modo `fixed_qr`. */
  fixedQr?: FixedQrView | null;
  /** Método del pago, necesario para reintentar el mismo método. */
  methodCode?: PaymentView["methodCode"];
  /** `payments.expires_at` (ISO-8601) o `null` si el pago no vence. */
  expiresAt: string | null;
  paymentStatus: PaymentStatus;
  /** Estado efectivo de la orden leído en el RSC (R2). */
  orderStatus: string;
};

const INSTRUCTIONS = [
  "Abre la app de tu banco o billetera.",
  "Buscá la opción «Pagar con QR» o «Transferir».",
  "Usa el código de pago que aparece en esta pantalla.",
  "Un administrador confirmará tu pago y verás el cambio en el detalle del pedido.",
] as const;

const FIXED_QR_INSTRUCTIONS = [
  "Abre la app de Binance o una billetera compatible con QR.",
  "Escaneá el código QR que aparece en esta pantalla.",
  "Transferí el monto exacto que se indica en el detalle del pago.",
  "Un administrador confirmará tu pago y verás el cambio en el detalle del pedido.",
] as const;

/** Estados de pago que ya no admiten esperar el QR. */
const CLOSED_STATUSES = new Set<PaymentStatus>(["expired", "failed", "mismatch"]);

/**
 * Paso QR con datos reales de `payments` (AC-SF-13): monto, referencia y vencimiento
 * salen del servidor; el countdown usa reloj inyectado (nunca `Date.now()` en la lógica pura).
 */
export function QrPaymentView({
  token,
  amount,
  currency,
  publicCode,
  paymentId,
  displayPayload,
  fixedQr = null,
  methodCode = "qr_bob",
  expiresAt,
  paymentStatus,
  orderStatus,
}: QrPaymentViewProps) {
  const router = useRouter();
  const isFixedQr = fixedQr !== null;
  const instructions = isFixedQr ? FIXED_QR_INSTRUCTIONS : INSTRUCTIONS;
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [currentOrderStatus, setCurrentOrderStatus] = useState(orderStatus);
  const orderExpired = orderStatus === "expired" || currentOrderStatus === "expired";
  const notPayable = retryError === "ORDER_NOT_PAYABLE";

  useEffect(() => {
    return startQrOrderWatcher({
      token,
      initialOrderStatus: orderStatus,
      fetchImpl: fetch,
      onOrderStatus: (status) => setCurrentOrderStatus(status),
      onPaid: () => {
        clearPendingOrderIfToken(token);
        router.replace(`/pedido/${token}`);
      },
    });
  }, [token, orderStatus, router]);

  useEffect(() => {
    // Solo UI: tick del navegador, no un job del servidor.
    const tick = () => setNowMs(Date.now());
    const immediate = window.setTimeout(tick, 0);
    const id = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(immediate);
      window.clearInterval(id);
    };
  }, []);

  const expiredByTime =
    nowMs !== null && isPaymentExpired(expiresAt, nowMs);
  const expired = expiredByTime || CLOSED_STATUSES.has(paymentStatus);
  const remainingSeconds =
    nowMs === null ? null : computeRemainingSeconds(expiresAt, nowMs);
  const expiryMessage = orderExpired
    ? "El pedido venció. Puedes volver a comprar los productos."
    : expired
      ? "El tiempo para pagar venció. Puedes iniciar un pago nuevo."
      : null;

  async function retryPayment() {
    setRetrying(true);
    setRetryError(null);
    try {
      const response = await fetch(
        `/api/orders/${encodeURIComponent(token)}/payment`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({ methodCode }),
        },
      );
      if (!response.ok) {
        const body = (await response.json()) as { code?: unknown };
        setRetryError(typeof body.code === "string" ? body.code : "UNKNOWN_ERROR");
        return;
      }
      // La página se re-renderiza con el pago abierto más nuevo.
      router.refresh();
    } catch {
      setRetryError("NETWORK_ERROR");
    } finally {
      setRetrying(false);
    }
  }

  return (
    <div
      data-testid="qr-payment-view"
      data-status={paymentStatus}
      className="relative mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6 sm:gap-6 sm:px-6 sm:py-8"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-36"
        style={{
          backgroundImage:
            "radial-gradient(ellipse 75% 90% at 10% 0%, color-mix(in srgb, var(--color-brand) 30%, transparent), transparent 70%), radial-gradient(ellipse 50% 70% at 95% 10%, color-mix(in srgb, var(--color-action) 18%, transparent), transparent 65%)",
        }}
      />

      <div className="relative z-10 grid grid-cols-1 gap-5 lg:grid-cols-[1fr_380px] lg:gap-6">
        <div className="flex flex-col gap-4 sm:gap-5">
          <Link
            href={`/pedido/${token}`}
            className="inline-flex min-h-11 w-fit items-center text-sm font-medium text-action-text transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            ← Ver mi pedido
          </Link>

          <CheckoutStepper current={2} />

          <header>
            <h1 className="text-xl font-bold tracking-tight text-text sm:text-2xl">
              {isFixedQr ? "Pago con Binance Pay" : "Pago con QR Boliviano"}
            </h1>
            {expiryMessage ? (
              <p className="mt-1 text-sm text-danger">{expiryMessage}</p>
            ) : null}
          </header>

          <QrCodeDisplay
            displayPayload={displayPayload}
            fixedQr={fixedQr}
            remainingSeconds={remainingSeconds}
            expired={expired}
          />

          <ol className="flex list-decimal flex-col gap-2.5 pl-5 text-sm text-muted marker:font-semibold marker:text-action-text">
            {instructions.map((step) => (
              <li key={step} className="pl-1 leading-relaxed text-text">
                {step}
              </li>
            ))}
          </ol>

          {expired && !orderExpired && !notPayable ? (
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => void retryPayment()}
                disabled={retrying}
                className="inline-flex min-h-11 w-fit items-center justify-center rounded-xl bg-action px-4 text-sm font-semibold text-text transition-[filter] duration-150 ease-out hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:opacity-60"
              >
                {retrying ? "Reintentando…" : "Reintentar pago"}
              </button>
            </div>
          ) : null}

          {orderExpired ? <RepurchaseButton token={token} /> : null}

          {retryError ? (
            <div role="alert" className="text-sm text-danger">
              <p className="font-semibold">{checkoutErrorCopy(retryError).title}</p>
              {checkoutErrorCopy(retryError).action ? (
                <p className="mt-0.5">{checkoutErrorCopy(retryError).action}</p>
              ) : null}
            </div>
          ) : null}
        </div>

        <aside className="h-fit lg:sticky lg:top-20">
          <PaymentDetails
            amount={amount}
            currency={currency}
            publicCode={publicCode}
            paymentId={paymentId}
            expired={expired}
          />
        </aside>
      </div>
    </div>
  );
}
