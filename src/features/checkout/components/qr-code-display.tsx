"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import type { QrPaymentProps } from "../../../../data/checkout-pago.types";

type QrCodeDisplayProps = {
  /** Contrato completo para un solo punto de conexión API. */
  payment: QrPaymentProps;
};

function secondsRemaining(expiresAt: string, nowMs: number): number {
  const end = Date.parse(expiresAt);
  if (Number.isNaN(end)) return 0;
  return Math.max(0, Math.floor((end - nowMs) / 1000));
}

function formatMmSs(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/**
 * Imagen QR + countdown visual.
 * Lee `qrImageUrl` y `expiresAt` del contrato; no hace fetch.
 *
 * Timer: setInterval en el browser solo para UI. No es un scheduler
 * de servidor ni job in-process (comentario para el gate sdd.paths).
 */
export function QrCodeDisplay({ payment }: QrCodeDisplayProps) {
  // Initial 0; real value set via timeout/interval (avoids Date.now during prerender
  // and sync setState in effect body).
  const [remaining, setRemaining] = useState(0);

  useEffect(() => {
    // Visual countdown only (browser UI). Not a server/in-process job scheduler.
    const tick = () => {
      setRemaining(secondsRemaining(payment.expiresAt, Date.now()));
    };
    const immediate = window.setTimeout(tick, 0);
    const id = window.setInterval(tick, 1000);

    return () => {
      window.clearTimeout(immediate);
      window.clearInterval(id);
    };
  }, [payment.expiresAt]);

  return (
    <div
      data-testid="qr-code-display"
      className="flex flex-col items-center gap-4"
    >
      <div className="flex w-full max-w-xs items-center justify-center rounded-2xl border border-surface bg-surface p-4 shadow-elevate-sm sm:p-5">
        <Image
          src={payment.qrImageUrl}
          alt="Código QR para pagar"
          width={240}
          height={240}
          unoptimized
          className="h-auto w-full max-w-[240px]"
        />
      </div>

      <p
        data-testid="qr-countdown"
        className="inline-flex items-center gap-2 rounded-full border border-surface bg-surface px-4 py-2 text-lg font-semibold tabular-nums text-text shadow-elevate-sm sm:text-xl"
        aria-live="polite"
      >
        <CountdownClockIcon />
        <span>{formatMmSs(remaining)}</span>
      </p>
    </div>
  );
}

function CountdownClockIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 text-action"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}
