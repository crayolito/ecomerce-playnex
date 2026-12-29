"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/surface";
import { QrCodeDisplay } from "@/features/checkout/components/qr-code-display";
import {
  binanceCopyValues,
  copyTextToClipboard,
} from "@/features/checkout/lib/binance-payment-format";
import {
  computeRemainingSeconds,
  isPaymentExpired,
} from "@/features/order-confirmation/lib/expiry-countdown";
import {
  formatWalletAmount,
  WALLET_RATE_MISSING_NOTICE,
  type WalletView,
} from "@/lib/currency/wallet-money";
import {
  WALLET_TOPUP_POLL_INTERVAL_MS,
  startWalletTopupPoll,
  type WalletTopupPollController,
} from "@/features/cuenta/lib/wallet-topup-poll";
import {
  formatTopupRequest,
  walletTopupStateKind,
  walletTopupSyncFeedback,
} from "@/features/cuenta/lib/wallet-topup-presentation";
import type { WalletTopupClientView } from "@/features/cuenta/lib/wallet-topup-types";

type WalletTopupViewProps = {
  token: string;
  initialTopup: WalletTopupClientView;
  balanceUsd: string;
  view: WalletView;
};

const INSTRUCTIONS = [
  "Abre la app de Binance o una billetera compatible con QR.",
  "Escanea el código QR o copia el monto exacto.",
  "Transfiere el monto exacto y escribe el código de 5 caracteres en la nota.",
  "La pantalla verifica tu pago automáticamente; también podés tocar «Verificar».",
] as const;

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
      <Button type="button" variant="outline" onClick={() => void handleCopy()} data-testid={testId}>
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

function BackToWalletLink() {
  return (
    <Link
      href="/cuenta/billetera"
      className="inline-flex min-h-11 w-fit items-center text-sm font-medium text-action-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
    >
      ← Ver mi billetera
    </Link>
  );
}

function ResultActions({
  primaryLabel,
  primaryHref,
}: {
  primaryLabel: string;
  primaryHref: string;
}) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <Button href={primaryHref} variant="primary" size="md">
        {primaryLabel}
      </Button>
      <Button href="/catalogo" variant="outline" size="md">
        Seguir comprando
      </Button>
    </div>
  );
}

/**
 * Pantalla de recarga por token (S4): QR fijo, monto exacto USDT, código de
 * nota, contador de 15 min, poll cada 10 s + «Verificar», y estados de éxito,
 * revisión, vencida y mismatch. Nunca redirige automáticamente al confirmar.
 */
export function WalletTopupView({
  token,
  initialTopup,
  balanceUsd,
  view,
}: WalletTopupViewProps) {
  const router = useRouter();
  const controllerRef = useRef<WalletTopupPollController | null>(null);
  const [liveTopup, setLiveTopup] = useState<{
    source: WalletTopupClientView;
    value: WalletTopupClientView;
  }>({ source: initialTopup, value: initialTopup });
  if (liveTopup.source !== initialTopup) {
    setLiveTopup({ source: initialTopup, value: initialTopup });
  }
  const topup = liveTopup.value;
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verifyMessage, setVerifyMessage] = useState<string | null>(null);

  const isOpenStatus = topup.status === "created" || topup.status === "pending";
  const expiredByTime = nowMs !== null && isPaymentExpired(topup.expiresAt, nowMs);
  const shouldPoll = isOpenStatus && !expiredByTime;

  useEffect(() => {
    if (!shouldPoll) return;
    const controller = startWalletTopupPoll({
      token,
      fetchImpl: fetch,
      onResult: (outcome) => {
        const next = outcome.data?.topup;
        if (next) setLiveTopup((prev) => ({ ...prev, value: next }));
      },
      onConfirmed: () => {
        // El saldo se lee del servidor: refresh trae el balance actualizado.
        router.refresh();
      },
    });
    controllerRef.current = controller;
    return () => {
      controller.stop();
      controllerRef.current = null;
    };
  }, [token, router, shouldPoll]);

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

  const effectiveStatus = isOpenStatus && expiredByTime ? "expired" : topup.status;
  const kind = walletTopupStateKind(effectiveStatus);
  const copyValues = binanceCopyValues({
    amountExpected: topup.amountUsdtExpected,
    noteCode: topup.noteCode,
  });
  const remainingSeconds =
    nowMs === null ? null : computeRemainingSeconds(topup.expiresAt, nowMs);

  async function handleVerify() {
    if (!controllerRef.current) return;
    setVerifying(true);
    setVerifyMessage(null);
    try {
      const outcome = await controllerRef.current.verifyManual();
      if (!outcome) return;
      setVerifyMessage(
        walletTopupSyncFeedback({
          result: outcome.data?.binanceSync.result,
          errorCode: outcome.errorCode,
          correlationId: outcome.correlationId,
        }),
      );
    } finally {
      setVerifying(false);
    }
  }

  return (
    <div
      data-testid="wallet-topup-view"
      data-status={effectiveStatus}
      className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10"
    >
      {kind === "success" ? (
        <section
          data-testid="wallet-topup-success"
          className="flex flex-col items-center gap-5 text-center"
        >
          <div className="flex flex-col items-center gap-2">
            <h1 className="text-h1 font-bold tracking-tight text-text">Recarga acreditada</h1>
            <p
              data-testid="wallet-topup-success-amount"
              className="text-display font-bold tabular-nums leading-none text-success"
            >
              +{formatWalletAmount(topup.baseUsdt, view)}
            </p>
            <p data-testid="wallet-topup-success-balance" className="text-base text-muted">
              Saldo actual: {formatWalletAmount(balanceUsd, view)}
            </p>
            {view.rateMissing ? (
              <p className="text-sm text-muted">{WALLET_RATE_MISSING_NOTICE}</p>
            ) : null}
          </div>
          <ResultActions primaryLabel="Ver mi billetera" primaryHref="/cuenta/billetera" />
        </section>
      ) : kind === "pending" ? (
        <>
          <BackToWalletLink />
          <header className="flex flex-col gap-2">
            <h1 className="text-h1 font-bold tracking-tight text-text">Recargar saldo</h1>
            <p data-testid="wallet-topup-summary" className="text-base text-muted">
              Recargás {formatTopupRequest(topup, view)} · Enviá {copyValues.amount} USDT ·
              Tasa usada 1 USD = {topup.fxRateToBob} Bs
            </p>
          </header>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-8">
            <div className="flex flex-col gap-4 sm:gap-5">
              <QrCodeDisplay
                displayPayload=""
                fixedQr={topup.fixedQr}
                remainingSeconds={remainingSeconds}
                expired={false}
              />

              <Panel
                as="div"
                data-testid="wallet-topup-instructions"
                aria-labelledby="wallet-topup-data-heading"
                className="flex flex-col gap-4 p-4 sm:p-5"
              >
                <h2 id="wallet-topup-data-heading" className="text-h3 font-semibold text-text">
                  Datos para transferir
                </h2>

                <div className="flex flex-col gap-2">
                  <p className="text-sm text-muted">Monto exacto a enviar</p>
                  <p
                    data-testid="wallet-topup-amount"
                    className="font-mono text-h1 font-bold tabular-nums text-text select-all"
                  >
                    {copyValues.amount} USDT
                  </p>
                  <CopyButton
                    value={copyValues.amount}
                    label="Copiar monto"
                    testId="wallet-topup-copy-amount"
                  />
                </div>

                <div className="flex flex-col gap-2 border-t border-white/10 pt-4">
                  <p className="text-sm text-muted">Pon este código en la nota</p>
                  <p
                    data-testid="wallet-topup-note-code"
                    className="font-mono text-h1 font-bold tracking-widest text-text select-all"
                  >
                    {copyValues.noteCode}
                  </p>
                  <CopyButton
                    value={copyValues.noteCode}
                    label="Copiar código"
                    testId="wallet-topup-copy-code"
                  />
                </div>
              </Panel>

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
                  data-testid="wallet-topup-verify-button"
                  className="w-fit"
                >
                  {verifying ? "Verificando…" : "Verificar"}
                </Button>
                <p data-testid="wallet-topup-auto-status" className="text-sm text-muted">
                  Comprobando tu pago automáticamente cada{" "}
                  {WALLET_TOPUP_POLL_INTERVAL_MS / 1000} s.
                </p>
                {verifyMessage ? (
                  <p
                    role="status"
                    aria-live="polite"
                    data-testid="wallet-topup-verify-message"
                    className="text-sm leading-relaxed text-muted"
                  >
                    {verifyMessage}
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        </>
      ) : kind === "expired" ? (
        <section data-testid="wallet-topup-expired" className="flex flex-col items-center gap-4 text-center">
          <h1 className="text-h1 font-bold tracking-tight text-text">Recarga vencida</h1>
          <p className="max-w-md text-base text-muted">
            El tiempo para pagar esta recarga venció. Podés crear una recarga nueva.
          </p>
          <ResultActions primaryLabel="Crear recarga nueva" primaryHref="/cuenta/billetera" />
        </section>
      ) : kind === "review" ? (
        <section data-testid="wallet-topup-review" className="flex flex-col items-center gap-4 text-center">
          <h1 className="text-h1 font-bold tracking-tight text-text">Recarga en revisión</h1>
          <p className="max-w-md text-base text-muted">
            Estamos revisando esta recarga. No se acreditó saldo todavía.
          </p>
          <ResultActions primaryLabel="Ver mi billetera" primaryHref="/cuenta/billetera" />
        </section>
      ) : kind === "mismatch" ? (
        <section data-testid="wallet-topup-mismatch" className="flex flex-col items-center gap-4 text-center">
          <h1 className="text-h1 font-bold tracking-tight text-text">
            No pudimos acreditar tu recarga
          </h1>
          <p className="max-w-md text-base text-muted">
            El pago no coincidió con los datos de esta recarga. Soporte lo revisará; no se
            acreditó saldo.
          </p>
          <ResultActions primaryLabel="Ver mi billetera" primaryHref="/cuenta/billetera" />
        </section>
      ) : (
        <section data-testid="wallet-topup-rejected" className="flex flex-col items-center gap-4 text-center">
          <h1 className="text-h1 font-bold tracking-tight text-text">Recarga rechazada</h1>
          <p className="max-w-md text-base text-muted">
            No se acreditó saldo por esta recarga. Si tenés dudas, contactá a soporte.
          </p>
          <ResultActions primaryLabel="Ver mi billetera" primaryHref="/cuenta/billetera" />
        </section>
      )}
    </div>
  );
}
