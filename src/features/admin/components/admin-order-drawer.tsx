"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";
import { AlertModal } from "@/components/alert-modal";
import { toast } from "@/components/toast";
import { clearOrderAttentionAction, getOrderAction } from "../actions/orders";
import type { OrderDetailDTO } from "../application/get-order";
import { ADMIN_CTA_CLASS, ADMIN_INPUT_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";
import { ORDER_BUYER_TYPE_LABEL, ORDER_ORIGIN_LABEL } from "../lib/manual-order-labels";
import { formatOrderAmount, formatOrderDay } from "../lib/order-format";
import { AdminDrawer } from "./admin-drawer";
import { ConfigAlert } from "./admin-config-cards";
import { OrderStatusBadge } from "./admin-estado-badge";
import { adminDeliveryStatusLabel } from "./admin-entregas-view";
import { AdminRefundFailedItemModal } from "./admin-refund-decision-modal";

type OrderDrawerProps = {
  orderId: string | null;
  onClose: () => void;
  /** Tras despejar la atención: la tabla recarga para reflejar el cambio. */
  onAttentionCleared: (message: string) => void;
  /** Tras reembolsar un ítem: la tabla recarga para reflejar estado/entrega. */
  onOrderChanged?: () => void;
};

/**
 * AC-ORD-2/3/6 — detalle del pedido en panel lateral. Lee por action (solo
 * `orderId`), muestra `failure_reason` interno y referencias, y único mutador:
 * despejar `needs_attention` con motivo. Nunca pide estado ni contenido.
 */
export function AdminOrderDrawer({
  orderId,
  onClose,
  onAttentionCleared,
  onOrderChanged,
}: OrderDrawerProps) {
  const [detail, setDetail] = useState<OrderDetailDTO | null>(null);
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [error, setError] = useState<{ code: string; correlationId: string } | null>(null);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const [chatMessage, setChatMessage] = useState("");
  const [chatPending, setChatPending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [refundTarget, setRefundTarget] = useState<{
    id: string;
    productTitle: string;
  } | null>(null);

  // Reinicio síncrono al cambiar de pedido (estado derivado de props, patrón React).
  if (orderId !== loadedId) {
    setLoadedId(orderId);
    setDetail(null);
    setReason("");
    setError(null);
    setConfirmClear(false);
    setChatMessage("");
    setChatError(null);
    setChatPending(false);
    setRefundTarget(null);
  }

  useEffect(() => {
    if (orderId === null) return;
    let cancelled = false;
    startTransition(async () => {
      const result = await getOrderAction({ orderId });
      if (cancelled) return;
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setDetail(result.data);
    });
    return () => {
      cancelled = true;
    };
  }, [orderId, refreshTick]);

  const handleClose = useCallback(() => {
    setConfirmClear(false);
    onClose();
  }, [onClose]);

  const handleClearAttention = useCallback(() => {
    const target = detail;
    setConfirmClear(false);
    if (!target) return;
    startTransition(async () => {
      const result = await clearOrderAttentionAction({ orderId: target.order.id, reason });
      if (!result.ok) {
        setError(result.error);
        toast.error(`No se pudo despejar (${result.error.code})`);
        return;
      }
      const message = result.data.cleared
        ? `Atención despejada para ${target.order.publicCode}.`
        : `${target.order.publicCode} ya no requería atención.`;
      toast.success(message);
      setDetail({ ...target, order: { ...target.order, needsAttention: false } });
      setReason("");
      onAttentionCleared(message);
    });
  }, [detail, onAttentionCleared, reason]);

  const handleStartChat = useCallback(() => {
    const target = detail;
    if (!target || chatPending) return;
    const message = chatMessage.trim();
    if (message.length < 1 || message.length > 4000) {
      setChatError("El mensaje debe tener entre 1 y 4000 caracteres.");
      return;
    }
    setChatPending(true);
    setChatError(null);
    void (async () => {
      try {
        const res = await fetch("/api/chat/conversations/admin", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ orderId: target.order.id, message }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          data?: { conversationId?: string };
          code?: string;
        };
        if (!res.ok || !body.data?.conversationId) {
          setChatError(
            body.code
              ? `No se pudo iniciar el chat (${body.code}).`
              : "No se pudo iniciar el chat.",
          );
          return;
        }
        router.push(`/admin/conversaciones/${body.data.conversationId}`);
      } catch {
        setChatError("No se pudo iniciar el chat. Revisá tu conexión.");
      } finally {
        setChatPending(false);
      }
    })();
  }, [chatMessage, chatPending, detail, router]);

  return (
    <AdminDrawer
      open={orderId !== null}
      title={detail ? `Pedido ${detail.order.publicCode}` : "Pedido"}
      onClose={handleClose}
      testId="admin-order-drawer"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={handleClose} className={ADMIN_SECONDARY_CTA_CLASS}>
            Cerrar
          </button>
          {detail?.order.needsAttention ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              disabled={reason.trim().length === 0 || isPending}
              className={ADMIN_CTA_CLASS}
            >
              Despejar atención
            </button>
          ) : null}
        </div>
      }
    >
      {detail ? (
        <div className="space-y-5 text-sm">
          {error ? (
            <ConfigAlert tone="error">No se pudo completar la acción ({error.code} · ref. {error.correlationId}).</ConfigAlert>
          ) : null}
          <dl className="grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted">Estado</dt>
              <dd className="mt-1"><OrderStatusBadge status={detail.order.status} /></dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted">Total</dt>
              <dd className="mt-1 tabular-nums text-text">{formatOrderAmount(detail.order.total, detail.order.currency)}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted">Cliente</dt>
              <dd className="mt-1 text-text">{detail.order.clientEmail || "Sin contacto"}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted">Fecha</dt>
              <dd className="mt-1 tabular-nums text-text">{formatOrderDay(detail.order.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted">Origen</dt>
              <dd className="mt-1 text-text">{ORDER_ORIGIN_LABEL[detail.order.origin] ?? detail.order.origin}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted">Comprador</dt>
              <dd className="mt-1 text-text">{ORDER_BUYER_TYPE_LABEL[detail.order.buyerType] ?? detail.order.buyerType}</dd>
            </div>
            {detail.order.createdByAdmin ? (
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium uppercase tracking-wide text-muted">Creado por admin</dt>
                <dd className="mt-1 text-text">{detail.order.createdByAdmin.email ?? "Sin email"}</dd>
              </div>
            ) : null}
          </dl>

          <section aria-label="Ítems del pedido" className="space-y-2">
            <h3 className="text-xs font-medium uppercase tracking-wide text-muted">Ítems</h3>
            <ul className="space-y-2">
              {detail.items.map((item) => (
                <li key={item.id} className="rounded-lg border border-surface bg-bg px-3 py-2">
                  <p className="text-text">{item.productTitle} · {item.variantName}</p>
                  <p className="text-xs text-muted tabular-nums">
                    {item.quantity} × {item.unitPrice} = {item.lineTotal} ·{" "}
                    {adminDeliveryStatusLabel(item)}
                  </p>
                  {item.failureReason ? <p className="text-xs text-danger">Motivo interno: {item.failureReason}</p> : null}
                  {item.isProviderFailure &&
                  item.fulfillmentStatus === "failed" &&
                  item.refundStatus !== "done" ? (
                    item.canWalletRefund ? (
                      <button
                        type="button"
                        aria-label={`Reembolsar a billetera: ${item.productTitle}`}
                        className={`${ADMIN_CTA_CLASS} mt-2`}
                        onClick={() =>
                          setRefundTarget({
                            id: item.id,
                            productTitle: item.productTitle,
                          })
                        }
                      >
                        Reembolsar a billetera
                      </button>
                    ) : detail.order.buyerType === "guest" ? (
                      <p className="mt-1 text-xs text-muted">
                        Pedido de invitado: coordinar el reembolso por el medio original.
                      </p>
                    ) : null
                  ) : null}
                </li>
              ))}
            </ul>
          </section>

          <section aria-label="Pagos del pedido" className="space-y-2">
            <h3 className="text-xs font-medium uppercase tracking-wide text-muted">Pagos</h3>
            {detail.payments.length === 0 ? (
              <p className="text-muted">Sin pagos registrados.</p>
            ) : (
              <ul className="space-y-2">
                {detail.payments.map((payment) => (
                  <li key={payment.id} className="rounded-lg border border-surface bg-bg px-3 py-2">
                    <p className="text-text">{payment.methodCode} · {payment.status}</p>
                    <p className="text-xs text-muted tabular-nums">
                      {formatOrderAmount(payment.amountExpected, payment.currency)} · {formatOrderDay(payment.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="Referencias del pedido" className="space-y-1">
            <h3 className="text-xs font-medium uppercase tracking-wide text-muted">Referencias</h3>
            <p className="text-text">Conversación: {detail.conversationId ?? "sin conversación"}</p>
            <p className="text-text">
              Reembolsos: {detail.refundIds.length > 0 ? `${detail.refundIds.length} solicitud(es)` : "ninguno"}
            </p>
            {detail.conversationId ? (
              <div className="pt-1">
                <Link
                  href={`/admin/conversaciones/${detail.conversationId}`}
                  data-testid="admin-order-ver-chat"
                  className={ADMIN_SECONDARY_CTA_CLASS}
                >
                  Ver conversación
                </Link>
              </div>
            ) : (
              <div className="mt-3 space-y-2" data-testid="admin-order-iniciar-chat">
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium uppercase tracking-wide text-muted">Iniciar chat con el cliente</span>
                  <textarea
                    data-testid="admin-order-chat-message"
                    className={ADMIN_INPUT_CLASS}
                    rows={3}
                    maxLength={4000}
                    value={chatMessage}
                    onChange={(event) => setChatMessage(event.target.value)}
                    placeholder="Escribí el primer mensaje para el cliente"
                  />
                </label>
                {chatError ? (
                  <p role="alert" data-testid="admin-order-chat-error" className="text-xs text-danger">{chatError}</p>
                ) : null}
                <button
                  type="button"
                  data-testid="admin-order-iniciar-chat-btn"
                  onClick={handleStartChat}
                  disabled={chatPending || chatMessage.trim().length === 0}
                  className={`${ADMIN_CTA_CLASS} disabled:cursor-not-allowed disabled:opacity-50`}
                >
                  {chatPending ? "Iniciando…" : "Iniciar chat"}
                </button>
              </div>
            )}
          </section>

          {detail.order.needsAttention ? (
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium uppercase tracking-wide text-muted">Motivo del despeje</span>
              <textarea
                className={ADMIN_INPUT_CLASS}
                rows={3}
                maxLength={300}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Qué se resolvió (queda en la auditoría)"
              />
            </label>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-muted" aria-busy="true">Cargando pedido…</p>
      )}

      <AlertModal
        open={confirmClear}
        title="Despejar atención del pedido"
        description={
          detail
            ? `Se marca ${detail.order.publicCode} como revisado. No cambia el estado del pedido ni del pago.`
            : ""
        }
        confirmLabel="Despejar"
        cancelLabel="Cancelar"
        onConfirm={handleClearAttention}
        onCancel={() => setConfirmClear(false)}
      />
      {refundTarget ? (
        <AdminRefundFailedItemModal
          open
          orderItemId={refundTarget.id}
          orderCode={detail?.order.publicCode ?? ""}
          productTitle={refundTarget.productTitle}
          onClose={() => setRefundTarget(null)}
          onRefunded={() => {
            setRefreshTick((tick) => tick + 1);
            onOrderChanged?.();
          }}
        />
      ) : null}
    </AdminDrawer>
  );
}
