"use client";

import { useActionState, useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Panel } from "@/components/ui/surface";
import {
  checkTopupInput,
  formatTopupRequest,
  INITIAL_WALLET_TOPUP_STATE,
  topupCreditPreview,
  topupFormCopy,
  walletTopupActionErrorMessage,
  walletTopupErrorCopy,
} from "@/features/cuenta/lib/wallet-topup-presentation";
import { formatMoney } from "@/lib/currency/money";
import type { WalletView } from "@/lib/currency/wallet-money";
import { resumeWalletTopupAction, startWalletTopupAction } from "./actions";

export type OpenTopupSummary = {
  amountBob: string;
  baseUsdt: string;
  status: string;
};

type WalletTopupPanelProps = {
  openTopup: OpenTopupSummary | null;
  view: WalletView;
};

/**
 * Billetera → recarga (S3/S4): botón «Recargar saldo», montos rápidos y monto
 * manual. La validación real vive en el servidor; acá solo hay UX inmediata y
 * la tarjeta de la recarga abierta que reemite su token en servidor.
 */
export function WalletTopupPanel({ openTopup, view }: WalletTopupPanelProps) {
  const inputId = useId();
  const formId = useId();
  const [formOpen, setFormOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [clientError, setClientError] = useState<string | null>(null);
  const [formState, formAction, formPending] = useActionState(
    startWalletTopupAction,
    INITIAL_WALLET_TOPUP_STATE,
  );
  const [resumeState, resumeAction, resumePending] = useActionState(
    resumeWalletTopupAction,
    INITIAL_WALLET_TOPUP_STATE,
  );

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (!checkTopupInput(amount, view)) {
      event.preventDefault();
      setClientError(walletTopupErrorCopy("WALLET_TOPUP_INVALID_AMOUNT", view));
      return;
    }
    setClientError(null);
  }

  const copy = topupFormCopy(view);
  const creditPreview = topupCreditPreview(amount, view);
  const serverError =
    formState.status === "error"
      ? walletTopupActionErrorMessage(formState.code, formState.correlationId, view)
      : null;

  return (
    <div className="flex flex-col gap-4">
      {openTopup ? (
        openTopup.status === "review" ? (
          <Panel
            as="div"
            data-testid="wallet-topup-review-pending"
            className="flex flex-col gap-1.5"
          >
            <p className="text-base font-semibold text-text">Recarga en revisión</p>
            <p className="text-sm text-muted">
              Tenés una recarga de {formatTopupRequest(openTopup, view)} en revisión.
              No se acreditó saldo todavía.
            </p>
          </Panel>
        ) : (
          <Panel
            as="div"
            data-testid="wallet-topup-pending"
            className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <p className="text-base font-semibold text-text">
                Recarga pendiente de {formatTopupRequest(openTopup, view)}
              </p>
              <p className="mt-1 text-sm text-muted">
                Seguí el pago de tu recarga abierta con el mismo monto y código.
              </p>
            </div>
            <form action={resumeAction} className="flex flex-col items-start gap-2">
              <Button
                type="submit"
                variant="outline"
                size="md"
                disabled={resumePending}
                data-testid="wallet-topup-resume"
              >
                {resumePending ? "Abriendo…" : "Ver estado"}
              </Button>
              {resumeState.status === "error" ? (
                <p role="alert" className="text-sm text-danger">
                  {walletTopupActionErrorMessage(
                    resumeState.code,
                    resumeState.correlationId,
                    view,
                  )}
                </p>
              ) : null}
            </form>
          </Panel>
        )
      ) : null}

      <div className="flex flex-col gap-3">
        <div>
          <Button
            type="button"
            variant="primary"
            size="md"
            onClick={() => setFormOpen((open) => !open)}
            aria-expanded={formOpen}
            aria-controls={formId}
            data-testid="wallet-topup-open"
          >
            Recargar saldo
          </Button>
        </div>

        {formOpen ? (
          <form
            id={formId}
            action={formAction}
            onSubmit={handleSubmit}
            noValidate
            data-testid="wallet-topup-form"
            className="flex flex-col gap-4 rounded-lg border border-white/10 bg-surface p-4 shadow-elevate-sm sm:p-5"
          >
            <div role="group" aria-label="Montos rápidos" className="flex flex-wrap gap-2">
              {copy.quickAmounts.map((value) => (
                <Button
                  key={value}
                  type="button"
                  variant={amount === value ? "primary" : "outline"}
                  size="sm"
                  aria-pressed={amount === value}
                  onClick={() => {
                    setAmount(value);
                    setClientError(null);
                  }}
                  data-testid={`wallet-topup-quick-${value}`}
                >
                  {formatMoney(value, view.currency)}
                </Button>
              ))}
            </div>

            <Field
              label={copy.label}
              htmlFor={inputId}
              hint={copy.hint}
              error={clientError}
            >
              <Input
                id={inputId}
                name={copy.fieldName}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                maxLength={8}
                placeholder={copy.placeholder}
                value={amount}
                aria-invalid={clientError ? true : undefined}
                onChange={(event) => {
                  setAmount(event.target.value);
                  setClientError(null);
                }}
              />
            </Field>

            {view.currency === "BOB" ? (
              <p
                aria-live="polite"
                data-testid="wallet-topup-credit-preview"
                className="text-sm tabular-nums text-muted"
              >
                {creditPreview
                  ? `Se acreditan ${creditPreview} en tu billetera.`
                  : "El monto se acredita en USD."}
              </p>
            ) : null}

            {serverError ? (
              <p
                role="alert"
                data-testid="wallet-topup-form-error"
                className="rounded-md border border-danger px-3 py-2 text-sm text-danger"
              >
                {serverError}
              </p>
            ) : null}

            <div>
              <Button type="submit" variant="primary" size="md" disabled={formPending}>
                {formPending ? "Creando recarga…" : "Continuar con el pago"}
              </Button>
            </div>
          </form>
        ) : null}
      </div>
    </div>
  );
}
