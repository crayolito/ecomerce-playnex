"use client";

import { useId, useState, type FormEvent } from "react";
import { formatMoney } from "@/lib/currency/money";
import { parseStoreCurrency } from "@/lib/currency/store-currency";
import { useTurnstileChallenge } from "@/components/turnstile";
import { checkoutErrorCopy } from "../lib/checkout-error-copy";
import { GuestTurnstileSlot } from "./guest-turnstile-slot";

type RecoverOrderRow = {
  publicCode: string;
  status: string;
  total: string;
  currency: string;
  displayTotal?: string;
  displayCurrency?: string;
  createdAt: string;
};

const CTA_CLASS =
  "inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-action px-4 py-2.5 text-sm font-medium text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100";

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/**
 * Recuperar pedidos de invitado (AC-SF-19). El servidor responde siempre `200` con la
 * lista (posiblemente vacía): el copy de "vacío" es neutro para no revelar existencia.
 */
export function OrderRecoverClient({
  turnstileSiteKey,
}: {
  turnstileSiteKey: string | null;
}) {
  const emailId = useId();
  const errorId = `${emailId}-error`;
  const [email, setEmail] = useState("");
  const {
    token: captchaToken,
    setTokenFromWidget,
    resetKey: turnstileResetKey,
    resetAfterResponse: resetCaptchaAfterResponse,
    resetAfterNetworkError: resetCaptchaAfterNetworkError,
  } = useTurnstileChallenge();
  const [submitting, setSubmitting] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [orders, setOrders] = useState<RecoverOrderRow[] | null>(null);

  const canSubmit = !submitting && email.trim() !== "" && captchaToken !== "";
  const errorCopy = errorCode ? checkoutErrorCopy(errorCode) : null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setErrorCode(null);
    let receivedResponse = false;
    try {
      const response = await fetch("/api/orders/recover", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          email: email.trim(),
          captchaToken,
        }),
      });
      receivedResponse = true;
      if (!response.ok) {
        const body = (await response.json()) as { code?: unknown };
        setErrorCode(typeof body.code === "string" ? body.code : "UNKNOWN_ERROR");
        setOrders(null);
        return;
      }
      const body = (await response.json()) as { data?: { orders?: RecoverOrderRow[] } };
      setOrders(body.data?.orders ?? []);
    } catch {
      setErrorCode("NETWORK_ERROR");
      setOrders(null);
    } finally {
      if (receivedResponse) resetCaptchaAfterResponse();
      else resetCaptchaAfterNetworkError();
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-8 sm:px-6 sm:py-10">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-bold tracking-tight text-text sm:text-2xl">
          Recuperar mis pedidos
        </h1>
        <p className="text-sm leading-relaxed text-muted">
          Ingresa el correo con el que compraste y te mostramos tus últimos pedidos.
        </p>
      </header>

      <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor={emailId} className="text-sm font-medium text-text">
            Correo electrónico
          </label>
          <input
            id={emailId}
            name="email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-describedby={errorCode ? errorId : undefined}
            aria-invalid={errorCode ? true : undefined}
            className="min-h-11 w-full rounded-lg border border-surface bg-bg px-3 py-2 text-base text-text sm:text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          />
        </div>

        <GuestTurnstileSlot
          siteKey={turnstileSiteKey}
          onToken={setTokenFromWidget}
          resetKey={turnstileResetKey}
        />

        {errorCopy ? (
          <p id={errorId} role="alert" className="text-sm text-danger">
            {errorCopy.title}
            {errorCopy.action ? ` ${errorCopy.action}.` : null}
          </p>
        ) : null}

        <button type="submit" disabled={!canSubmit} className={CTA_CLASS}>
          {submitting ? "Buscando…" : "Buscar mis pedidos"}
        </button>
      </form>

      {orders !== null ? (
        <section aria-live="polite" className="flex flex-col gap-3">
          <h2 className="text-base font-semibold text-text">Pedidos encontrados</h2>
          {orders.length === 0 ? (
            <p className="rounded-xl border border-surface bg-surface px-4 py-3 text-sm text-muted">
              No encontramos pedidos para ese correo. Revisa el email usado en la compra.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {orders.map((order) => (
                <li
                  key={order.publicCode}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-surface bg-surface px-4 py-3 text-sm"
                >
                  <span className="font-semibold text-text">{order.publicCode}</span>
                  <span className="text-muted">{formatDate(order.createdAt)}</span>
                  <span className="tabular-nums text-text">
                    {formatMoney(
                      order.displayTotal ?? order.total,
                      parseStoreCurrency(order.displayCurrency ?? order.currency),
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted">
            Para abrir un pedido usa el enlace que te enviamos al correo al comprar.
          </p>
        </section>
      ) : null}
    </div>
  );
}
