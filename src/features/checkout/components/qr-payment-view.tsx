"use client";

import Link from "next/link";
import { useState } from "react";
import type { QrPaymentProps } from "../../../../data/checkout-pago.types";
import type { StoreCurrency } from "@/lib/currency/store-currency";
import { PaymentDetails } from "./payment-details";
import { QrCodeDisplay } from "./qr-code-display";

type QrPaymentViewProps = {
  /** Campos del contrato sin `expiresAt` (se arma al montar). */
  paymentBase: Omit<QrPaymentProps, "expiresAt">;
  /** Segundos iniciales del countdown mock (22:27 = 1347). */
  countdownInitialSeconds: number;
  currency: StoreCurrency;
};

const INSTRUCTIONS = [
  "Abrí la app de tu banco o billetera.",
  'Buscá la opción «Pagar con QR» o «Escanear QR».',
  "Escaneá el código que aparece en esta pantalla.",
  "Esperá la confirmación automática del pago.",
] as const;

function buildPayment(
  paymentBase: Omit<QrPaymentProps, "expiresAt">,
  countdownInitialSeconds: number,
): QrPaymentProps {
  return {
    ...paymentBase,
    expiresAt: new Date(
      Date.now() + countdownInitialSeconds * 1000,
    ).toISOString(),
  };
}

/**
 * Paso 3: pago con QR Boliviano.
 * `expiresAt` se arma en el cliente (adjust-during-render) — evita Date.now en prerender
 * y setState síncrono en useEffect.
 */
export function QrPaymentView({
  paymentBase,
  countdownInitialSeconds,
  currency,
}: QrPaymentViewProps) {
  const [payment, setPayment] = useState<QrPaymentProps | null>(null);
  const [boundSeconds, setBoundSeconds] = useState<number | null>(null);

  // Client-only init / rebind when countdown seed changes (no effect setState).
  if (typeof window !== "undefined") {
    if (payment === null || boundSeconds !== countdownInitialSeconds) {
      setBoundSeconds(countdownInitialSeconds);
      setPayment(buildPayment(paymentBase, countdownInitialSeconds));
    }
  }

  if (!payment) {
    return (
      <div
        data-testid="qr-payment-view"
        className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-8 sm:px-6"
        aria-busy="true"
      >
        <div className="h-8 w-64 rounded-md bg-surface" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_380px]">
          <div className="h-72 rounded-2xl bg-surface" />
          <div className="h-48 rounded-2xl bg-surface" />
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="qr-payment-view"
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
            href="/"
            className="inline-flex min-h-11 w-fit items-center text-sm font-medium text-action transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            ← Volver al inicio
          </Link>

          <header>
            <h1 className="text-xl font-bold tracking-tight text-text sm:text-2xl">
              Pago con QR Boliviano
            </h1>
          </header>

          <QrCodeDisplay payment={payment} />

          <ol className="flex list-decimal flex-col gap-2.5 pl-5 text-sm text-muted marker:font-semibold marker:text-action">
            {INSTRUCTIONS.map((step) => (
              <li key={step} className="pl-1 leading-relaxed text-text">
                {step}
              </li>
            ))}
          </ol>
        </div>

        <aside className="h-fit lg:sticky lg:top-20">
          <PaymentDetails payment={payment} currency={currency} />
        </aside>
      </div>
    </div>
  );
}
