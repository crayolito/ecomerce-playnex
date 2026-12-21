"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type {
  ChatDeliveryContextDTO,
  ChatDeliveryContextItemDTO,
  ChatMessageDTO,
  ChatStatus,
} from "../domain/types";
import {
  deliveryApiErrorMessage,
  deliveryTypeLabel,
  formatShortDateTime,
} from "../lib/chat-ui";
import { DeliveryModal } from "./delivery-modal";

type CompleteResponse = {
  orderId: string;
  itemId: string;
  deliveryId: string;
  conversationClosed: boolean;
};

const SECONDARY_BUTTON =
  "inline-flex min-h-10 items-center justify-center rounded-lg border border-surface bg-surface px-3 text-xs font-medium text-text hover:border-action/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-50";

const PRIMARY_BUTTON =
  "inline-flex min-h-10 items-center justify-center rounded-lg bg-action px-3 text-xs font-medium text-text hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-50";

/**
 * Panel admin de entrega manual por chat (S7). Lista los ítems `awaiting_manual`
 * del pedido con su estado de borrador: botón «Entrega» / «Editar entrega» abre
 * el modal del tipo del ítem y «Completar entrega» confirma y cierra el ítem
 * con el borrador guardado en el servidor. Refresca contexto e hilo tras cada
 * acción; los errores de API se muestran inline sin romper la UI.
 */
export function DeliveryPanel({
  conversationId,
  conversationStatus,
  initialContext,
}: {
  conversationId: string;
  conversationStatus: ChatStatus;
  initialContext: ChatDeliveryContextDTO;
}) {
  const router = useRouter();
  const [syncedContext, setSyncedContext] = useState(initialContext);
  const [context, setContext] = useState<ChatDeliveryContextDTO>(initialContext);
  const [modalItemId, setModalItemId] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [completeError, setCompleteError] = useState<{
    itemId: string;
    message: string;
  } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Sincroniza con el contexto nuevo que llega del server tras router.refresh().
  if (initialContext !== syncedContext) {
    setSyncedContext(initialContext);
    setContext(initialContext);
  }

  const items = context.items;
  const modalItem =
    modalItemId === null
      ? null
      : (items.find((item) => item.orderItemId === modalItemId) ?? null);

  async function fetchFreshContext(): Promise<ChatDeliveryContextDTO | null> {
    try {
      const res = await fetch(
        `/api/chat/conversations/${encodeURIComponent(conversationId)}/delivery-context`,
        {
          method: "GET",
          headers: { accept: "application/json" },
          cache: "no-store",
        },
      );
      if (!res.ok) return null;
      const body = (await res.json().catch(() => ({}))) as {
        data?: ChatDeliveryContextDTO;
      };
      return body.data ?? null;
    } catch {
      return null;
    }
  }

  function handleDraftSent(message: ChatMessageDTO, orderItemId: string) {
    const fields = message.deliveryFields;
    setContext((prev) => ({
      ...prev,
      items: prev.items.map((item) => {
        if (item.orderItemId !== orderItemId) return item;
        const draftable =
          item.manualFulfillmentType === "code_pool" ||
          item.manualFulfillmentType === "account_pool";
        return {
          ...item,
          hasDraft: true,
          canComplete: conversationStatus === "open" && draftable,
          draft: fields
            ? {
                messageId: message.id,
                fields,
                updatedAt: message.editedAt ?? message.createdAt,
              }
            : item.draft,
        };
      }),
    }));
    setModalItemId(null);
    setConfirmingId(null);
    setCompleteError(null);
    setFeedback(
      "Mensaje de entrega enviado en el chat. Ya puedes completar la entrega.",
    );
    router.refresh();
  }

  async function handleComplete(item: ChatDeliveryContextItemDTO) {
    if (completingId) return;
    setCompletingId(item.orderItemId);
    setCompleteError(null);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/chat/conversations/${encodeURIComponent(conversationId)}/delivery-complete`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json",
          },
          cache: "no-store",
          body: JSON.stringify({ orderItemId: item.orderItemId }),
        },
      );
      const body = (await res.json().catch(() => ({}))) as {
        data?: CompleteResponse;
        code?: string;
        detail?: string;
      };
      if (!res.ok || !body.data) {
        setCompleteError({
          itemId: item.orderItemId,
          message: deliveryApiErrorMessage(body.code, body.detail),
        });
        if (
          body.code === "DELIVERY_ALREADY_DONE" ||
          body.code === "DELIVERY_ITEM_NOT_MANUAL" ||
          body.code === "CHAT_CONVERSATION_CLOSED"
        ) {
          const fresh = await fetchFreshContext();
          if (fresh) setContext(fresh);
          router.refresh();
        }
        return;
      }
      setConfirmingId(null);
      const fresh = await fetchFreshContext();
      if (fresh) {
        setContext(fresh);
      } else {
        setContext((prev) => ({
          ...prev,
          items: prev.items.filter(
            (entry) => entry.orderItemId !== item.orderItemId,
          ),
        }));
      }
      setFeedback(
        body.data.conversationClosed
          ? "Entrega completada. La conversación se cerró automáticamente."
          : "Entrega completada. Quedan otros ítems pendientes: la conversación sigue abierta hasta completar todos.",
      );
      router.refresh();
    } catch {
      setCompleteError({
        itemId: item.orderItemId,
        message: deliveryApiErrorMessage(undefined),
      });
    } finally {
      setCompletingId(null);
    }
  }

  return (
    <section
      data-testid="delivery-panel"
      aria-labelledby="delivery-panel-title"
      className="flex flex-col gap-3 rounded-2xl border border-surface bg-surface p-4 shadow-elevate-sm sm:p-5"
    >
      <header className="space-y-1">
        <h2 id="delivery-panel-title" className="text-base font-semibold text-text">
          Entrega manual
        </h2>
        <p className="text-xs leading-relaxed text-muted">
          Envía el contenido por el chat y luego completa la entrega. Puedes
          editar el mensaje de entrega hasta completarla. Si el pedido tiene
          varios ítems, la conversación sigue abierta hasta completar todos.
        </p>
      </header>

      {conversationStatus !== "open" ? (
        <p
          data-testid="delivery-closed-note"
          className="rounded-lg border border-surface bg-bg/60 px-3 py-2 text-xs text-muted"
        >
          La conversación está cerrada: la entrega ya no se puede editar ni
          completar desde este hilo.
        </p>
      ) : null}

      {feedback ? (
        <p
          role="status"
          aria-live="polite"
          data-testid="delivery-feedback"
          className="rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-sm text-success"
        >
          {feedback}
        </p>
      ) : null}

      {items.length === 0 ? (
        <p
          data-testid="delivery-empty"
          className="rounded-lg border border-surface bg-bg/60 px-3 py-3 text-sm text-muted"
        >
          No quedan ítems pendientes de entrega manual en este pedido.
        </p>
      ) : (
        <ul className="flex flex-col gap-3" data-testid="delivery-items">
          {items.map((item) => {
            const draftable =
              item.manualFulfillmentType === "code_pool" ||
              item.manualFulfillmentType === "account_pool";
            const canComplete =
              item.canComplete ||
              (item.hasDraft &&
                conversationStatus === "open" &&
                draftable);
            const isConfirming = confirmingId === item.orderItemId;
            const isCompleting = completingId === item.orderItemId;
            const itemError =
              completeError?.itemId === item.orderItemId
                ? completeError.message
                : null;
            const openDisabled =
              conversationStatus !== "open" || isCompleting;

            return (
              <li
                key={item.orderItemId}
                data-testid="delivery-item"
                data-type={item.manualFulfillmentType ?? "none"}
                className="rounded-xl border border-surface bg-bg/50 p-3 sm:p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <p className="break-words text-sm font-semibold text-text">
                      {item.productTitle}
                      {item.variantName ? ` · ${item.variantName}` : ""}
                    </p>
                    <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
                      <span className="rounded-full border border-surface bg-surface px-2 py-0.5 font-medium text-text">
                        {deliveryTypeLabel(item.manualFulfillmentType)}
                      </span>
                      <span>
                        Cantidad:{" "}
                        <span className="tabular-nums">{item.quantity}</span>
                      </span>
                      {item.hasDraft ? (
                        <span
                          data-testid="delivery-item-sent"
                          className="font-medium text-success"
                        >
                          Mensaje enviado en el chat
                        </span>
                      ) : (
                        <span
                          data-testid="delivery-item-pending"
                          className="font-medium text-warning"
                        >
                          Falta enviar el mensaje de entrega
                        </span>
                      )}
                    </p>
                    {item.draft?.updatedAt ? (
                      <p className="text-[11px] text-muted">
                        Última edición: {formatShortDateTime(item.draft.updatedAt)}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {draftable ? (
                      <button
                        type="button"
                        data-testid={
                          item.hasDraft ? "delivery-edit" : "delivery-open"
                        }
                        onClick={() => {
                          setCompleteError(null);
                          setModalItemId(item.orderItemId);
                        }}
                        disabled={openDisabled}
                        className={SECONDARY_BUTTON}
                      >
                        {item.hasDraft ? "Editar entrega" : "Entrega"}
                      </button>
                    ) : null}
                    {draftable ? (
                      <button
                        type="button"
                        data-testid="delivery-complete"
                        onClick={() => {
                          setCompleteError(null);
                          setConfirmingId(
                            isConfirming ? null : item.orderItemId,
                          );
                        }}
                        disabled={
                          !canComplete ||
                          isCompleting ||
                          conversationStatus !== "open"
                        }
                        title={
                          !canComplete
                            ? "Primero envía el mensaje de entrega en el chat"
                            : undefined
                        }
                        className={PRIMARY_BUTTON}
                      >
                        {isCompleting ? "Completando…" : "Completar entrega"}
                      </button>
                    ) : null}
                  </div>
                </div>

                {!draftable ? (
                  <p
                    data-testid="delivery-topup-note"
                    className="mt-2 text-xs text-muted"
                  >
                    Se entrega desde la cola de entregas.
                  </p>
                ) : null}

                {item.hasDraft && draftable ? (
                  <p className="mt-2 text-xs text-muted">
                    Si envías de nuevo desde «Editar entrega», se actualiza el
                    mismo mensaje del hilo.
                  </p>
                ) : null}

                {!item.hasDraft && draftable ? (
                  <p className="mt-2 text-xs text-muted">
                    El mensaje de entrega se envía al chat cuando completas el
                    formulario. El comprador lo ve como mensaje de soporte.
                  </p>
                ) : null}

                {isConfirming && canComplete ? (
                  <div
                    data-testid="delivery-confirm"
                    role="group"
                    aria-label="Confirmar completar entrega"
                    className="mt-3 space-y-2 rounded-lg border border-warning/40 bg-warning/10 p-3"
                  >
                    <p className="text-sm leading-relaxed text-text">
                      ¿Completar esta entrega? El comprador verá la entrega y el
                      ítem quedará marcado como entregado.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        data-testid="delivery-complete-confirm"
                        onClick={() => void handleComplete(item)}
                        disabled={isCompleting}
                        className={PRIMARY_BUTTON}
                      >
                        {isCompleting
                          ? "Completando…"
                          : "Confirmar y completar"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmingId(null);
                          setCompleteError(null);
                        }}
                        disabled={isCompleting}
                        className={SECONDARY_BUTTON}
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                ) : null}

                {itemError ? (
                  <p
                    role="alert"
                    aria-live="assertive"
                    data-testid="delivery-error"
                    className="mt-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger"
                  >
                    {itemError}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {modalItem ? (
        <DeliveryModal
          key={modalItem.orderItemId}
          conversationId={conversationId}
          item={modalItem}
          onClose={() => setModalItemId(null)}
          onSent={handleDraftSent}
        />
      ) : null}
    </section>
  );
}
