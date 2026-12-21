"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { BadgeShieldIcon, BadgeXIcon } from "@/features/account";
import { StatusBadge } from "@/features/account";
import { AdminRefundFailedItemModal } from "@/features/admin/components/admin-refund-decision-modal";
import { resolveProviderFailureAction } from "../actions/resolve-provider-failure";
import type { AdminProviderFailure } from "../data/admin-failures";

/**
 * Cola admin de fallos (U7.3 + S9): encargos `failed` / `requires_action` con
 * "resolver por chat" (sin reintento manual, AC-V27) y, si el ítem es falla de
 * proveedor de un cliente registrado, "reembolsar a billetera". La fila
 * muestra el código de orden — nunca el nombre interno del proveedor (7.5).
 */
export function AdminFailuresView({ failures }: { failures: AdminProviderFailure[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const [refundTarget, setRefundTarget] = useState<AdminProviderFailure | null>(null);

  if (failures.length === 0) {
    return (
      <p className="rounded-lg border border-surface bg-bg px-3 py-2 text-sm text-muted">
        Sin fallos pendientes: ningún encargo requiere decisión manual.
      </p>
    );
  }

  const resolve = (providerOrderId: string) => {
    startTransition(async () => {
      const result = await resolveProviderFailureAction({
        providerOrderId,
        note: (note[providerOrderId] ?? "").trim(),
      });
      if (result.ok) {
        setMessage({ tone: "ok", text: "Conversación creada; encargo marcado como resuelto." });
        router.refresh();
      } else {
        setMessage({
          tone: "error",
          text: `${result.error.code} (ref. ${result.error.correlationId})`,
        });
      }
    });
  };

  return (
    <div className="flex flex-col gap-3">
      {message ? (
        <p
          className={`rounded-lg border px-3 py-2 text-sm ${
            message.tone === "error" ? "border-danger/40 text-danger" : "border-success/40 text-success"
          }`}
        >
          {message.text}
        </p>
      ) : null}
      {failures.map((failure) => (
        <article
          key={failure.id}
          data-testid={`provider-failure-${failure.id}`}
          className="flex flex-col gap-3 rounded-xl border border-surface bg-bg p-4"
        >
          <header className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-1">
              <p className="font-medium text-text">
                {failure.orderPublicCode ?? "orden sin código"}
              </p>
              {failure.productTitle ? (
                <p className="text-sm text-text">{failure.productTitle}</p>
              ) : null}
              {failure.isProviderFailure ? (
                <p className="text-xs font-medium text-text">
                  {failure.refundStatus === "done"
                    ? "Reembolsado"
                    : "Fallo de proveedor · requiere reembolso"}
                </p>
              ) : failure.refundStatus === "done" ? (
                <p className="text-xs font-medium text-success">Reembolsado</p>
              ) : null}
              <p className="text-xs text-muted">
                {failure.lastError ?? "sin detalle"} · {failure.retryCount} intentos ·{" "}
                {new Date(failure.updatedAt).toLocaleString("es-BO")}
              </p>
            </div>
            {failure.status === "requires_action" ? (
              <StatusBadge label="Requiere acción" tone="warning" icon={<BadgeShieldIcon />} />
            ) : (
              <StatusBadge label="Fallido" tone="danger" icon={<BadgeXIcon />} />
            )}
          </header>
          {failure.isProviderFailure && failure.refundStatus !== "done" ? (
            <div className="flex flex-wrap items-center gap-2">
              {failure.canWalletRefund && failure.orderItemId ? (
                <button
                  type="button"
                  aria-label={`Reembolsar a billetera: ${failure.productTitle ?? failure.orderPublicCode ?? failure.id}`}
                  onClick={() => setRefundTarget(failure)}
                  className="rounded-lg border border-surface px-3 py-2 text-sm font-medium text-text disabled:opacity-50"
                >
                  Reembolsar a billetera
                </button>
              ) : failure.isGuestOrder ? (
                <span className="text-xs text-muted">
                  Pedido de invitado: coordinar el reembolso por el medio original.
                </span>
              ) : null}
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={note[failure.id] ?? ""}
              onChange={(e) => setNote((prev) => ({ ...prev, [failure.id]: e.target.value }))}
              placeholder="Nota para soporte (mínimo 3 caracteres)"
              aria-label={`Nota de resolución para ${failure.orderPublicCode ?? failure.id}`}
              className="min-w-0 flex-1 rounded-lg border border-surface bg-bg px-3 py-2 text-sm text-text"
            />
            <button
              type="button"
              disabled={pending || (note[failure.id] ?? "").trim().length < 3}
              onClick={() => resolve(failure.id)}
              className="rounded-lg border border-surface px-3 py-2 text-sm font-medium text-text disabled:opacity-50"
            >
              {pending ? "Abriendo chat…" : "Resolver por chat"}
            </button>
          </div>
        </article>
      ))}
      {refundTarget?.orderItemId ? (
        <AdminRefundFailedItemModal
          open
          orderItemId={refundTarget.orderItemId}
          orderCode={refundTarget.orderPublicCode ?? ""}
          productTitle={refundTarget.productTitle ?? "Producto"}
          onClose={() => setRefundTarget(null)}
          onRefunded={() => router.refresh()}
        />
      ) : null}
    </div>
  );
}
