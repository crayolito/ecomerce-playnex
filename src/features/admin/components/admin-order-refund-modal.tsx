"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { toast } from "@/components/toast";
import { refundOrderToWalletAction } from "../actions/refund-order-to-wallet";
import { ADMIN_CTA_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";
import { AdminCloseIcon } from "./admin-nav-icons";

type AdminOrderRefundModalProps = {
  open: boolean;
  orderId: string;
  orderCode: string;
  /** Con `orderItemId` reembolsa ese ítem; sin él, todos los ítems no reembolsados. */
  orderItemId?: string;
  productTitle?: string;
  onClose: () => void;
  onRefunded: () => void;
};

/**
 * Confirmación de «Reembolsar producto» / «Reembolsar pedido total» a la
 * billetera de un comprador registrado desde el detalle del pedido. El monto lo
 * calcula el servidor (prorrateo de Pagos); acá solo se advierte que es
 * irreversible.
 */
export function AdminOrderRefundModal({
  open,
  orderId,
  orderCode,
  orderItemId,
  productTitle,
  onClose,
  onRefunded,
}: AdminOrderRefundModalProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const key = open ? `${orderId}:${orderItemId ?? "all"}` : null;
  const [lastKey, setLastKey] = useState<string | null>(null);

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

  const isWholeOrder = !orderItemId;
  const title = isWholeOrder ? "Reembolsar pedido total" : "Reembolsar producto";
  const description = isWholeOrder
    ? "Se acreditará a la billetera del comprador el monto pagado por todos los ítems aún no reembolsados del pedido. Esta acción no se puede deshacer."
    : `Se acreditará a la billetera del comprador el monto pagado por «${productTitle ?? "este producto"}». Esta acción no se puede deshacer.`;

  const handleConfirm = () => {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await refundOrderToWalletAction(
          orderItemId ? { orderId, orderItemId } : { orderId },
        );
        if (!result.ok) {
          setError(
            `No se pudo reembolsar (${result.error.code} · ref. ${result.error.correlationId}).`,
          );
          return;
        }
        toast.success(
          isWholeOrder
            ? `Pedido ${orderCode} reembolsado a billetera`
            : `Reembolsado a billetera: ${productTitle ?? "producto"} (${orderCode})`,
        );
        onRefunded();
        onClose();
      } catch {
        setError("No se pudo reembolsar. Revisá tu conexión.");
      }
    });
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex min-h-dvh items-center justify-center bg-bg/80 p-4 sm:p-6"
      data-testid="admin-order-refund-modal"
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
              {title}
            </h2>
            <p className="text-sm leading-relaxed text-muted">{description}</p>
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
            <dt className="text-xs uppercase tracking-wide text-muted">
              {isWholeOrder ? "Alcance" : "Producto"}
            </dt>
            <dd className="text-text">
              {isWholeOrder ? "Todos los ítems no reembolsados" : productTitle}
            </dd>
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
            {pending ? "Reembolsando…" : title}
          </button>
        </div>
      </div>
    </div>
  );
}
