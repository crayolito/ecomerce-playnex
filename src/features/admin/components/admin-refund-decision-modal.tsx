"use client";

import { formatRefundAmount } from "@/lib/currency/wallet-money";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { toast } from "@/components/toast";
import { refundFailedItemToWalletAction } from "../actions/refund-failed-item";
import { ADMIN_CTA_CLASS, ADMIN_INPUT_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";
import type { RefundQueueRowDTO } from "../application/list-refund-queue";
import { AdminCloseIcon } from "./admin-nav-icons";

export type RefundDecisionKind = "wallet" | "coordinate" | "done" | "reject";

type DecisionCopy = {
  title: string;
  description: (row: RefundQueueRowDTO) => string;
  confirm: string;
};

/** Copys AC-ORD-8/9/9b/10: la UI advierte que coordinar mueve dinero fuera del sistema. */
export const REFUND_DECISION_COPY: Record<RefundDecisionKind, DecisionCopy> = {
  wallet: {
    title: "Acreditar a saldo",
    description: (row) =>
      `Se acredita ${formatRefundAmount(row.amountUsd, row.amountBob)} al saldo del comprador registrado. El importe lo fijó Pagos al solicitar el reembolso; no se recalcula.`,
    confirm: "Acreditar",
  },
  coordinate: {
    title: "Coordinar devolución",
    description: (row) =>
      `La solicitud de ${manualAmount(row)} queda aprobada y la transferencia se coordina fuera del sistema con el comprador. Ningún dinero se acredita automáticamente.`,
    confirm: "Coordinar",
  },
  done: {
    title: "Marcar devuelto",
    description: (row) =>
      `Confirmá que la devolución de ${manualAmount(row)} ya se realizó. La solicitud pasa a devuelta y se notifica al comprador.`,
    confirm: "Marcar devuelto",
  },
  reject: {
    title: "Rechazar solicitud",
    description: (row) =>
      `La solicitud de ${formatRefundAmount(row.amountUsd, row.amountBob)} queda rechazada sin mover dinero. El motivo queda en la auditoría y no se muestra al comprador.`,
    confirm: "Rechazar",
  },
};

type AdminRefundDecisionModalProps = {
  open: boolean;
  kind: RefundDecisionKind | null;
  row: RefundQueueRowDTO | null;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (values: { externalRef: string; reason: string }) => void;
};

/**
 * Confirmación con campos propios de cada acción (AC-ORD-9/9b/10). Bloqueante,
 * Esc cancela y el foco entra al panel: mismo patrón que `AdminImportModal`.
 */
export function AdminRefundDecisionModal({
  open,
  kind,
  row,
  pending,
  error,
  onClose,
  onConfirm,
}: AdminRefundDecisionModalProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [externalRef, setExternalRef] = useState("");
  const [reason, setReason] = useState("");
  const [lastKey, setLastKey] = useState<string | null>(null);
  const key = open && kind && row ? `${kind}:${row.refundId}` : null;

  // Al cambiar de acción o de solicitud, los campos arrancan vacíos (ajuste en render).
  if (key !== lastKey) {
    setLastKey(key);
    setExternalRef("");
    setReason("");
  }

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
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !kind || !row) return null;

  const copy = REFUND_DECISION_COPY[kind];
  const externalRefRequired = kind === "done";
  const confirmDisabled =
    pending ||
    (externalRefRequired && externalRef.trim().length === 0) ||
    (kind === "reject" && reason.trim().length === 0);

  return (
    <div
      className="fixed inset-0 z-50 flex min-h-dvh items-center justify-center bg-bg/80 p-4 sm:p-6"
      data-testid="refund-decision-modal"
      data-kind={kind}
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
            <h2 id={titleId} className="text-lg font-semibold text-text">{copy.title}</h2>
            <p className="text-sm leading-relaxed text-muted">{copy.description(row)}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted">
            <AdminCloseIcon />
          </button>
        </div>

        <dl className="mt-4 grid gap-2 rounded-lg border border-surface bg-bg px-3 py-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Pedido</dt>
            <dd className="tabular-nums text-text">{row.orderCode}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Comprador</dt>
            <dd className="text-text">{row.clientLabel}{row.clientEmail ? ` · ${row.clientEmail}` : ""}</dd>
          </div>
        </dl>

        {kind === "coordinate" || kind === "done" ? (
          <label className="mt-4 flex flex-col gap-1.5 text-sm">
            <span className="text-xs font-medium uppercase tracking-wide text-muted">
              Referencia de la transferencia {externalRefRequired ? "(obligatoria)" : "(opcional)"}
            </span>
            <input
              value={externalRef}
              onChange={(event) => setExternalRef(event.target.value)}
              maxLength={120}
              placeholder="Ej. TRF-2026-001"
              className={ADMIN_INPUT_CLASS}
            />
          </label>
        ) : null}

        {kind === "reject" ? (
          <label className="mt-4 flex flex-col gap-1.5 text-sm">
            <span className="text-xs font-medium uppercase tracking-wide text-muted">Motivo (1..300)</span>
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={300}
              rows={3}
              placeholder="Por qué se rechaza (queda en la auditoría)"
              className={ADMIN_INPUT_CLASS}
            />
          </label>
        ) : null}

        {error ? <p role="alert" className="mt-3 text-sm text-danger">{error}</p> : null}

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className={ADMIN_SECONDARY_CTA_CLASS}>
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => onConfirm({ externalRef: externalRef.trim(), reason: reason.trim() })}
            disabled={confirmDisabled}
            className={ADMIN_CTA_CLASS}
          >
            {pending ? "Procesando…" : copy.confirm}
          </button>
        </div>
      </div>
    </div>
  );
}

type AdminRefundFailedItemModalProps = {
  open: boolean;
  orderItemId: string;
  orderCode: string;
  productTitle: string;
  onClose: () => void;
  /** Se invoca tras el reembolso exitoso para refrescar la vista que lo abrió. */
  onRefunded: () => void;
};

/**
 * S9: confirmación de "Reembolsar a billetera" para un ítem con falla de
 * proveedor de un comprador registrado. Self-contained (llama la action admin),
 * con error inline y estado loading; reutiliza el patrón visual de los modales
 * de reembolso.
 */
export function AdminRefundFailedItemModal({
  open,
  orderItemId,
  orderCode,
  productTitle,
  onClose,
  onRefunded,
}: AdminRefundFailedItemModalProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [lastKey, setLastKey] = useState<string | null>(null);
  const key = open ? orderItemId : null;

  if (key !== lastKey) {
    setLastKey(key);
    setError(null);
  }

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

  if (!open) return null;

  const handleConfirm = () => {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await refundFailedItemToWalletAction({ orderItemId });
        if (!result.ok) {
          setError(
            `No se pudo reembolsar (${result.error.code} · ref. ${result.error.correlationId}).`,
          );
          return;
        }
        toast.success(`Reembolsado a billetera: ${orderCode}`);
        onRefunded();
        onClose();
      } catch {
        setError("No se pudo reembolsar. Revisá tu conexión.");
      }
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex min-h-dvh items-center justify-center bg-bg/80 p-4 sm:p-6"
      data-testid="refund-failed-item-modal"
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
            <h2 id={titleId} className="text-lg font-semibold text-text">
              Reembolsar a billetera
            </h2>
            <p className="text-sm leading-relaxed text-muted">
              Fallo de proveedor · requiere reembolso. Se acreditará a la billetera del comprador
              el monto pagado por este ítem. El ítem quedará como Reembolsado y esta acción no
              se puede deshacer.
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
            <dt className="text-xs uppercase tracking-wide text-muted">Pedido</dt>
            <dd className="tabular-nums text-text">{orderCode}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Producto</dt>
            <dd className="text-text">{productTitle}</dd>
          </div>
        </dl>

        {error ? (
          <p role="alert" className="mt-3 text-sm text-danger">
            {error}
          </p>
        ) : null}

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className={ADMIN_SECONDARY_CTA_CLASS}
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={pending}
            className={ADMIN_CTA_CLASS}
          >
            {pending ? "Reembolsando…" : "Reembolsar a billetera"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Manual payouts may be settled in either currency, so both references are shown. */
function manualAmount(row: { amountUsd: string | null; amountBob: string }): string {
  return row.amountUsd ? `${row.amountUsd} USD (${row.amountBob} BOB)` : `${row.amountBob} BOB`;
}
