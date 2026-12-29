"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { CustomerRowDTO } from "../application/list-customers";
import {
  ADMIN_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import { AdminCloseIcon } from "./admin-nav-icons";

export type WalletAdjustmentFormValues = {
  direction: "credit" | "debit";
  amountUsd: string;
  note: string;
  idempotencyKey: string;
};

type AdminCustomersWalletModalProps = {
  open: boolean;
  row: CustomerRowDTO | null;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (values: WalletAdjustmentFormValues) => void;
};

/**
 * Ajuste manual de saldo USD (S3): acreditar/debitar con monto y nota
 * obligatorios. El cliente solo manda el payload; saldos y actor se resuelven
 * en servidor. Mismo patrón bloqueante/accesible que `AdminRefundDecisionModal`.
 */
export function AdminCustomersWalletModal({
  open,
  row,
  pending,
  error,
  onClose,
  onSubmit,
}: AdminCustomersWalletModalProps) {
  const titleId = useId();
  const formId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const submissionRef = useRef<{ payload: string; key: string } | null>(null);
  const [direction, setDirection] = useState<"credit" | "debit">("credit");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [lastKey, setLastKey] = useState<string | null>(null);
  const formKey = open && row ? `${row.id}:${row.walletBalanceUsd}` : null;

  // Al abrir otro cliente o reabrir el modal, el formulario arranca vacío.
  if (formKey !== lastKey) {
    setLastKey(formKey);
    setDirection("credit");
    setAmount("");
    setNote("");
  }

  useEffect(() => {
    submissionRef.current = null;
  }, [formKey]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus();
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !pending) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, pending]);

  if (!open || !row) return null;

  const trimmedAmount = amount.trim();
  const trimmedNote = note.trim();
  const canSubmit = !pending && trimmedAmount.length > 0 && trimmedNote.length > 0;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
    const payload = `${direction}|${trimmedAmount}|${trimmedNote}`;
    if (!submissionRef.current || submissionRef.current.payload !== payload) {
      submissionRef.current = { payload, key: crypto.randomUUID() };
    }
    onSubmit({
      direction,
      amountUsd: trimmedAmount,
      note: trimmedNote,
      idempotencyKey: submissionRef.current.key,
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex min-h-dvh items-center justify-center bg-bg/80 p-4 sm:p-6"
      data-testid="customer-wallet-modal"
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="mx-auto w-full max-w-lg rounded-2xl border border-surface bg-surface p-5 shadow-elevate-lg outline-none sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 id={titleId} className="text-lg font-semibold text-text">Ajustar saldo</h2>
            <p className="text-sm leading-relaxed text-muted">
              El movimiento queda en la billetera del cliente y en la auditoría.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            aria-label="Cerrar"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted disabled:opacity-40"
          >
            <AdminCloseIcon />
          </button>
        </div>

        <dl className="mt-4 grid gap-2 rounded-lg border border-surface bg-bg px-3 py-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Cliente</dt>
            <dd className="text-text">{row.email}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Saldo actual</dt>
            <dd className="tabular-nums text-text">{row.walletBalanceUsd} USD</dd>
          </div>
        </dl>

        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
          <fieldset className="flex flex-col gap-2">
            <legend className="text-xs font-medium uppercase tracking-wide text-muted">Tipo de ajuste</legend>
            <div className="flex flex-col gap-2 sm:flex-row">
              <label className="flex min-h-11 flex-1 items-center gap-2 rounded-lg border border-surface bg-bg px-3 py-2 text-sm text-text">
                <input
                  type="radio"
                  name={`${formId}-direction`}
                  value="credit"
                  checked={direction === "credit"}
                  onChange={() => setDirection("credit")}
                  disabled={pending}
                  className="size-5 accent-action"
                />
                Acreditar
              </label>
              <label className="flex min-h-11 flex-1 items-center gap-2 rounded-lg border border-surface bg-bg px-3 py-2 text-sm text-text">
                <input
                  type="radio"
                  name={`${formId}-direction`}
                  value="debit"
                  checked={direction === "debit"}
                  onChange={() => setDirection("debit")}
                  disabled={pending}
                  className="size-5 accent-action"
                />
                Debitar
              </label>
            </div>
          </fieldset>

          <label className="flex flex-col gap-1.5 text-sm">
            <span className="text-xs font-medium uppercase tracking-wide text-muted">Monto (USD)</span>
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              required
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              disabled={pending}
              placeholder="0.00"
              className={ADMIN_INPUT_CLASS}
            />
          </label>

          <label className="flex flex-col gap-1.5 text-sm">
            <span className="text-xs font-medium uppercase tracking-wide text-muted">Nota (1..200)</span>
            <textarea
              required
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={200}
              rows={3}
              disabled={pending}
              placeholder="Motivo del ajuste (queda en la auditoría)"
              className={ADMIN_INPUT_CLASS}
            />
          </label>

          {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={pending}
              className={ADMIN_SECONDARY_CTA_CLASS}
            >
              Cancelar
            </button>
            <button type="submit" disabled={!canSubmit} className={ADMIN_CTA_CLASS}>
              {pending ? "Procesando…" : "Aplicar ajuste"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
