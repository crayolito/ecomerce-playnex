"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/currency/money";
import type { StoreCurrency } from "@/lib/currency/store-currency";
import { INTERNAL_ERROR } from "@/lib/errors/codes";
import {
  computeRemainingSeconds,
  isPaymentExpired,
} from "../../order-confirmation/lib/expiry-countdown";
import {
  binanceCopyValues,
  copyTextToClipboard,
} from "../lib/binance-payment-format";
import {
  BINANCE_SYNC_POLL_INTERVAL_MS,
  startBinancePaymentPoll,
  type BinancePaymentPollController,
} from "../lib/binance-payment-poll";
import { checkoutErrorCopy } from "../lib/checkout-error-copy";
import type { FixedQrView, PaymentStatus } from "../lib/contract";
import { clearPendingOrderIfToken } from "../lib/pending-order-storage";
import { CheckoutStepper } from "./checkout-stepper";
import { QrCodeDisplay } from "./qr-code-display";
import { RepurchaseButton } from "./repurchase-button";

type BinancePaymentViewProps = {
  token: string;
  amount: string;
  currency: StoreCurrency;
  displayAmount: string;
  displayCurrency: StoreCurrency;
  publicCode: string;
  paymentId: string;
  fixedQr: FixedQrView;
  noteCode: string;
  expiresAt: string | null;
  paymentStatus: PaymentStatus;
  orderStatus: string;
};

const INSTRUCTIONS = [
  "Abre la app de Binance o una billetera compatible con QR.",
  "Escanea el código QR o copia el monto exacto.",
  "Transfiere el monto exacto y escribe el código de 5 caracteres en la nota.",
  "La pantalla verifica tu pago automáticamente; también puedes tocar «Verificar».",
] as const;

const CLOSED_STATUSES = new Set<PaymentStatus>([
  "expired",
  "failed",
  "mismatch",
  "late_confirmed",
]);

const PAID_STATUSES = new Set(["paid", "fulfilling", "completed"]);

function CopyButton({
  value,
  label,
  testId,
}: {
  value: string;
  label: string;
  testId: string;
}) {
  const [status, setStatus] = useState<"idle" | "copied" | "error">("idle");

  async function handleCopy() {
    const ok = await copyTextToClipboard(navigator.clipboard, value);
    setStatus(ok ? "copied" : "error");
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        type="button"
        variant="outline"
        onClick={() => void handleCopy()}
        data-testid={testId}
      >
        {label}
      </Button>
      <span
        role="status"
        aria-live="polite"
        data-testid={`${testId}-status`}
        className="min-h-5 text-xs font-medium text-muted"
      >
        {status === "copied"
          ? "Copiado"
          : status === "error"
            ? "No se pudo copiar"
            : ""}
      </span>
    </div>
  );
}

function manualFeedback(outcome: {
  errorCode: string | null;
  correlationId: string | null;
  data: { order: { status: string }; binanceSync: { result: string } } | null;
}): string | null {
  if (outcome.errorCode) {
    const copy = checkoutErrorCopy(outcome.errorCode);
    const message = copy.action
      ? `${copy.title}. ${copy.action}`
      : copy.title;
    if (outcome.errorCode === INTERNAL_ERROR && outcome.correlationId) {
      return `${message} Código de referencia: ${outcome.correlationId}`;
    }
    return message;
  }
  if (!outcome.data) return null;
  if (PAID_STATUSES.has(outcome.data.order.status)) return null;
  switch (outcome.data.binanceSync.result) {
    case "error":
      return "No pudimos verificar el pago. Reintenta en unos segundos.";
    case "throttled":
      return "Espera unos segundos antes de verificar de nuevo.";
    case "unconfigured":
      return "La verificación automática no está disponible en este momento.";
    case "synced":
      return "Todavía no registramos tu pago. Seguimos comprobando automáticamente.";
    default:
      return null;
  }
}

/**
 * Pantalla de cobro Binance SAPI (S9): QR fijo del admin, monto exacto y código
 * con botones de copiar, contador de 15 min, botón «Verificar» y poll automático
 * cada 10 s con redirección única a `/pedido/[token]` al confirmarse el pago.
 */
export function BinancePaymentView({
  token,
  amount,
  currency,
  displayAmount,
  displayCurrency,
  publicCode,
  paymentId,
  fixedQr,
  noteCode,
  expiresAt,
  paymentStatus,
  orderStatus,
}: BinancePaymentViewProps) {
  const router = useRouter();
  const controllerRef = useRef<BinancePaymentPollController | null>(null);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [currentOrderStatus, setCurrentOrderStatus] = useState(orderStatus);
  const [currentPaymentStatus, setCurrentPaymentStatus] =
    useState<PaymentStatus>(paymentStatus);
  const [verifying, setVerifying] = useState(false);
  const [verifyMessage, setVerifyMessage] = useState<string | null>(null);

  const copyValues = binanceCopyValues({ amountExpected: amount, noteCode });
  const orderExpired =
    orderStatus === "expired" || currentOrderStatus === "expired";
  const expiredByTime = nowMs !== null && isPaymentExpired(expiresAt, nowMs);
  const expired = expiredByTime || CLOSED_STATUSES.has(currentPaymentStatus);
  const remainingSeconds =
    nowMs === null ? null : computeRemainingSeconds(expiresAt, nowMs);
  const expiryMessage = orderExpired
    ? "El pedido venció. Puedes volver a comprar los productos."
    : expired
      ? "El tiempo para pagar venció. Puedes iniciar un pago nuevo."
      : null;

  useEffect(() => {
    const controller = startBinancePaymentPoll({
      token,
      fetchImpl: fetch,
      onResult: (outcome) => {
        if (outcome.data) {
          setCurrentOrderStatus(outcome.data.order.status);
          if (outcome.data.payment) {
            setCurrentPaymentStatus(outcome.data.payment.status);
          }
        }
      },
      onPaid: () => {
        clearPendingOrderIfToken(token);
        router.replace(`/pedido/${token}`);
      },
    });
    controllerRef.current = controller;
    return () => {
      controller.stop();
      controllerRef.current = null;
    };
  }, [token, router]);

  useEffect(() => {
    // Solo UI: tick del navegador del contador, no un job del servidor.
    const tick = () => setNowMs(Date.now());
    const immediate = window.setTimeout(tick, 0);
    const id = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(immediate);
      window.clearInterval(id);
    };
  }, []);

  async function handleVerify() {
    setVerifying(true);
    setVerifyMessage(null);
    try {
      const outcome = await controllerRef.current?.verifyManual();
      if (!outcome) return;
      setVerifyMessage(manualFeedback(outcome));
    } finally {
      setVerifying(false);
    }
  }

  return (
    <div
      data-testid="binance-payment-view"
      data-status={currentPaymentStatus}
      className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6 sm:gap-6 sm:px-6 sm:py-8"
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-8">
        <div className="flex flex-col gap-4 sm:gap-5">
          <Link
            href={`/pedido/${token}`}
            className="inline-flex min-h-11 w-fit items-center text-sm font-medium text-action-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            ← Ver mi pedido
          </Link>

          <CheckoutStepper current={2} />

          <header className="flex flex-col gap-2">
            <h1 className="text-h1 font-bold tracking-tight text-text">
              Pago con Binance Pay
            </h1>
            <p className="text-base text-muted" data-testid="binance-what-next">
              Escanea el QR, transfiere el monto exacto y escribe el código en la nota.
              Verificamos tu pago automáticamente.
            </p>
            {expiryMessage ? (
              <p className="text-sm font-medium text-danger">{expiryMessage}</p>
            ) : null}
          </header>

          <QrCodeDisplay
            displayPayload=""
            fixedQr={fixedQr}
            remainingSeconds={remainingSeconds}
            expired={expired}
          />

          <section
            data-testid="binance-payment-instructions"
            className="flex flex-col gap-4 rounded-lg border border-white/10 bg-surface p-4 shadow-elevate-sm sm:p-5"
            aria-labelledby="binance-payment-data-heading"
          >
            <h2
              id="binance-payment-data-heading"
              className="text-h3 font-semibold text-text"
            >
              Datos para transferir
            </h2>

            <div className="flex flex-col gap-2">
              <p className="text-sm text-muted">Monto exacto a pagar</p>
              <p
                data-testid="binance-amount"
                className="font-mono text-h1 font-bold tabular-nums text-text select-all"
              >
                {copyValues.amount} {currency}
              </p>
              {displayCurrency !== currency ? (
                <p
                  data-testid="binance-display-equivalent"
                  className="text-sm text-muted"
                >
                  Equivale a {formatMoney(displayAmount, displayCurrency)}
                </p>
              ) : null}
              <CopyButton
                value={copyValues.amount}
                label="Copiar monto"
                testId="binance-copy-amount"
              />
            </div>

            <div className="flex flex-col gap-2 border-t border-white/10 pt-4">
              <p className="text-sm text-muted">Pon este código en la nota</p>
              <p
                data-testid="binance-note-code"
                className="font-mono text-h1 font-bold tracking-widest text-text select-all"
              >
                {copyValues.noteCode}
              </p>
              <CopyButton
                value={copyValues.noteCode}
                label="Copiar código"
                testId="binance-copy-code"
              />
            </div>
          </section>

          <ol className="flex list-decimal flex-col gap-2.5 pl-5 text-base text-muted marker:font-semibold marker:text-text">
            {INSTRUCTIONS.map((step) => (
              <li key={step} className="pl-1 leading-relaxed text-text">
                {step}
              </li>
            ))}
          </ol>

          <div className="flex flex-col gap-2">
            <Button
              type="button"
              variant="primary"
              onClick={() => void handleVerify()}
              disabled={verifying}
              data-testid="binance-verify-button"
              className="w-fit"
            >
              {verifying ? "Verificando…" : "Verificar"}
            </Button>
            <p
              data-testid="binance-auto-status"
              className="text-sm text-muted"
            >
              Comprobando tu pago automáticamente cada{" "}
              {BINANCE_SYNC_POLL_INTERVAL_MS / 1000} s.
            </p>
            {verifyMessage ? (
              <p
                role="status"
                aria-live="polite"
                data-testid="binance-verify-message"
                className="text-sm leading-relaxed text-muted"
              >
                {verifyMessage}
              </p>
            ) : null}
          </div>

          {expired || orderExpired ? <RepurchaseButton token={token} /> : null}
        </div>

        <aside className="h-fit lg:sticky lg:top-20">
          <div
            data-testid="binance-payment-details"
            className="flex flex-col gap-4 rounded-lg border border-white/10 bg-surface p-4 shadow-elevate-sm sm:gap-5 sm:p-5"
          >
            <h2 className="text-h3 font-semibold text-text">Detalles del pedido</h2>

            <dl className="flex flex-col gap-3 text-sm">
              <div className="flex flex-col gap-0.5">
                <dt className="text-muted">Pedido</dt>
                <dd className="text-text">{publicCode}</dd>
              </div>
              <div className="flex flex-col gap-0.5">
                <dt className="text-muted">Referencia de pago</dt>
                <dd className="break-all font-medium tabular-nums text-text">
                  {paymentId}
                </dd>
              </div>
            </dl>

            <div
              role="status"
              className="rounded-md border border-warning/40 bg-surface px-3 py-2.5 text-sm leading-relaxed text-warning"
            >
              {expired || orderExpired
                ? "El pago expiró. Puedes volver a comprar los productos."
                : "Transfiere el monto exacto con el código en la nota. La verificación es automática."}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
