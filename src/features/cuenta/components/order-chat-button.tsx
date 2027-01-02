"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export type OrderChatTarget =
  | { topic: "manual_request"; orderId: string }
  | { topic: "order_issue"; orderId: string; note?: string };

type OrderChatButtonProps = {
  target: OrderChatTarget;
  label: string;
  testId: string;
  /** Para tickets de pedido: pide el motivo y lo envía como nota de la conversación. */
  promptNote?: boolean;
};

const GENERIC_ERROR = "No pudimos abrir el chat. Prueba de nuevo en unos minutos.";
const MAX_NOTE = 280;
const NOTE_ERROR = "Cuéntanos qué pasó con tu pedido (1 a 280 caracteres).";

/**
 * Opens the per-order conversation for a manual delivery or an order issue and
 * navigates to the thread detail. The server authorizes the order and reuses
 * the open conversation idempotently; for `order_issue` with `promptNote`, the
 * customer writes a short reason first and it travels as `note`.
 */
export function OrderChatButton({
  target: baseTarget,
  label,
  testId,
  promptNote = false,
}: OrderChatButtonProps) {
  const router = useRouter();
  const noteId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [note, setNote] = useState("");

  async function openConversation(noteValue?: string) {
    if (pending) return;
    const trimmed = noteValue?.trim() ?? "";
    if (promptNote && baseTarget.topic === "order_issue") {
      if (trimmed.length < 1 || trimmed.length > MAX_NOTE) {
        setError(NOTE_ERROR);
        return;
      }
    }
    setPending(true);
    setError(null);
    try {
      const target: OrderChatTarget =
        promptNote && baseTarget.topic === "order_issue"
          ? { ...baseTarget, note: trimmed }
          : baseTarget;
      const response = await fetch("/api/chat/conversations", {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
        },
        body: JSON.stringify(target),
      });
      if (response.status === 401) {
        setError("Tu sesión venció. Vuelve a iniciar sesión.");
        setPending(false);
        return;
      }
      if (!response.ok) {
        setError(GENERIC_ERROR);
        setPending(false);
        return;
      }
      const body = (await response.json()) as {
        data?: { request?: { id?: string } };
      };
      const conversationId = body.data?.request?.id;
      if (!conversationId) {
        setError(GENERIC_ERROR);
        setPending(false);
        return;
      }
      // Stay disabled while navigation is in flight to prevent double sends.
      router.push(`/cuenta/soporte-garantias/${conversationId}`);
    } catch {
      setError(GENERIC_ERROR);
      setPending(false);
    }
  }

  function handleOpen() {
    if (promptNote && !formOpen) {
      setError(null);
      setFormOpen(true);
      return;
    }
    void openConversation();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void openConversation(note);
  }

  function handleCancel() {
    if (pending) return;
    setFormOpen(false);
    setNote("");
    setError(null);
  }

  if (promptNote) {
    if (!formOpen) {
      return (
        <div className="flex flex-col gap-1">
          <Button
            type="button"
            onClick={handleOpen}
            disabled={pending}
            variant="outline"
            size="md"
            data-testid={testId}
          >
            {pending ? "Abriendo chat…" : label}
          </Button>
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
        </div>
      );
    }

    return (
      <form
        onSubmit={handleSubmit}
        className="flex w-full flex-col gap-2 rounded-lg border border-white/10 bg-bg p-3"
        data-testid={`${testId}-form`}
      >
        <label htmlFor={noteId} className="text-sm font-medium text-text">
          Contanos qué pasó con tu pedido
        </label>
        <textarea
          id={noteId}
          name="note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={MAX_NOTE}
          rows={3}
          required
          placeholder="Ej.: no me llegó el producto o tengo un problema con la entrega manual"
          className="min-h-24 w-full resize-y rounded-lg border border-surface bg-surface px-3 py-2 text-base text-text placeholder:text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action sm:text-sm"
        />
        <div className="flex items-center justify-between gap-2 text-xs text-muted">
          <span>Máximo 280 caracteres.</span>
          <span className="tabular-nums">
            {note.length}/{MAX_NOTE}
          </span>
        </div>
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            disabled={pending}
            variant="primary"
            size="md"
            data-testid={`${testId}-submit`}
          >
            {pending ? "Creando ticket…" : "Crear ticket"}
          </Button>
          <Button
            type="button"
            onClick={handleCancel}
            disabled={pending}
            variant="outline"
            size="md"
          >
            Cancelar
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <Button
        type="button"
        onClick={handleOpen}
        disabled={pending}
        variant="outline"
        size="md"
        data-testid={testId}
      >
        {pending ? "Abriendo chat…" : label}
      </Button>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
