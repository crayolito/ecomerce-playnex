"use client";

import { formatRefundAmount } from "@/lib/currency/wallet-money";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "@/components/toast";
import type { ChatRequestDTO } from "../domain/types";
import {
  chatStatusLabel,
  chatTopicLabel,
  refundStatusLabel,
} from "../../cuenta/lib/status-labels";

const MAX_NOTE = 280;

function createErrorMessage(code: string | undefined): string {
  switch (code) {
    case "CHAT_RATE_LIMITED":
      return "Demasiadas solicitudes. Espera unos instantes y vuelve a intentar.";
    case "CHAT_NOTE_INVALID":
    case "VALIDATION_FAILED":
      return "La nota debe tener entre 1 y 280 caracteres.";
    case "CHAT_ORDER_ACCESS_DENIED":
    case "CHAT_NOT_PARTICIPANT":
      return "No pudimos validar el acceso a este pedido.";
    default:
      return "No pudimos abrir la solicitud. Intenta de nuevo.";
  }
}

/**
 * Panel de solicitudes del invitado en `/pedido/[token]` (§5.2). El token se
 * lee de la ruta con `useParams()` y solo viaja en el POST; nunca se recibe
 * por props ni se pinta en el DOM. Sin cierre, reembolso, mensajes ni adjuntos.
 */
export function GuestSupportPanel({
  initialRequests,
  loadError = false,
  viewCurrency = "USD",
}: {
  initialRequests: ChatRequestDTO[];
  viewCurrency?: "BOB" | "USD";
  loadError?: boolean;
}) {
  const router = useRouter();
  const params = useParams<{ token?: string | string[] }>();
  const rawToken = params?.token;
  const orderToken = Array.isArray(rawToken) ? (rawToken[0] ?? "") : (rawToken ?? "");

  // Solicitudes creadas en esta sesión que todavía no volvieron en el refresh
  // del servidor; se derivan junto a `initialRequests` sin efectos de sync.
  const [pendingRequests, setPendingRequests] = useState<ChatRequestDTO[]>([]);
  const initialIds = new Set(initialRequests.map((item) => item.id));
  const requests = [
    ...pendingRequests.filter((item) => !initialIds.has(item.id)),
    ...initialRequests,
  ];
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    const trimmed = note.trim();
    if (trimmed.length < 1 || trimmed.length > MAX_NOTE) {
      setErrorMessage("La nota debe tener entre 1 y 280 caracteres.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/chat/conversations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          topic: "order_issue",
          note: trimmed,
          orderToken,
        }),
      });

      const body = (await res.json().catch(() => ({}))) as {
        problem?: { code?: string };
        code?: string;
        data?: { request?: ChatRequestDTO; accessToken?: string | null };
      };

      if (!res.ok) {
        setErrorMessage(
          createErrorMessage(body.code ?? body.problem?.code),
        );
        return;
      }

      const created = body.data?.request;
      if (created) {
        setPendingRequests((prev) => {
          const exists = prev.some((item) => item.id === created.id);
          if (exists) {
            return prev.map((item) => (item.id === created.id ? created : item));
          }
          return [created, ...prev];
        });
      }

      const wasExisting = body.data?.accessToken === null;
      setNote("");
      if (wasExisting) {
        const message = "Ya tienes una solicitud abierta.";
        setStatusMessage(message);
        toast.info(message);
      } else {
        const message = "Solicitud abierta.";
        setStatusMessage(message);
        toast.success(message);
      }
      router.refresh();
    } catch {
      setErrorMessage("No pudimos abrir la solicitud. Revisa tu conexión.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      data-testid="guest-support-panel"
      aria-labelledby="guest-support-heading"
      className="flex flex-col gap-4 rounded-2xl border border-surface bg-surface p-4 sm:p-5"
    >
      <h3
        id="guest-support-heading"
        className="text-base font-semibold text-text sm:text-lg"
      >
        Solicitudes de este pedido
      </h3>

      {loadError ? (
        <p role="alert" className="text-sm text-danger" data-testid="guest-support-load-error">
          No pudimos cargar tus solicitudes.
        </p>
      ) : requests.length === 0 ? (
        <p className="text-sm text-muted" data-testid="guest-support-empty">
          Todavía no abriste una solicitud.
        </p>
      ) : (
        <ul className="flex flex-col gap-3" data-testid="guest-support-list">
          {requests.map((request) => (
            <li
              key={request.id}
              data-testid="guest-support-item"
              data-status={request.status}
              className="rounded-xl bg-bg p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-text">
                    {chatTopicLabel(request.topic)}
                  </span>
                  <span className="rounded-full border border-surface bg-surface px-2 py-0.5 text-[11px] font-medium text-muted">
                    {chatStatusLabel(request.status)}
                  </span>
                </div>
                <span className="text-xs text-muted">
                  {new Date(request.createdAt).toLocaleDateString("es-BO")}
                </span>
              </div>
              {request.note ? (
                <p className="mt-1 whitespace-pre-line break-words text-sm text-text">
                  {request.note}
                </p>
              ) : null}
              {request.refund ? (
                <p className="mt-1 text-xs text-muted">
                  {refundStatusLabel(request.refund.status)} ·{" "}
                  {formatRefundAmount(
                    viewCurrency === "BOB" ? null : request.refund.amountUsd,
                    request.refund.amountBob,
                  )}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <form className="flex flex-col gap-3" onSubmit={handleSubmit} noValidate>
        <label htmlFor="guest-support-note" className="text-sm font-medium text-text">
          Cuéntanos qué pasó con tu pedido
        </label>
        <textarea
          id="guest-support-note"
          name="note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={MAX_NOTE}
          rows={4}
          required
          aria-describedby="guest-support-note-help"
          className="min-h-28 w-full resize-y rounded-lg border border-surface bg-bg px-3 py-2.5 text-base text-text placeholder:text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action sm:text-sm"
          placeholder="Escribe tu consulta (1 a 280 caracteres)"
        />
        <div
          id="guest-support-note-help"
          className="flex items-center justify-between gap-2 text-xs text-muted"
        >
          <span>Máximo 280 caracteres.</span>
          <span className="tabular-nums">
            {note.length}/{MAX_NOTE}
          </span>
        </div>

        {errorMessage ? (
          <p role="alert" aria-live="assertive" className="text-sm text-danger">
            {errorMessage}
          </p>
        ) : null}
        {statusMessage ? (
          <p
            role="status"
            aria-live="polite"
            data-testid="guest-support-status"
            className="text-sm font-medium text-text"
          >
            {statusMessage}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex min-h-11 items-center justify-center rounded-lg bg-action px-5 py-2.5 text-sm font-medium text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting ? "Abriendo…" : "Abrir solicitud"}
        </button>
      </form>
    </section>
  );
}
