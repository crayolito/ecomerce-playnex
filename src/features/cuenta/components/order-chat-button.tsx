"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export type OrderChatTarget =
  | { topic: "manual_request"; orderId: string }
  | { topic: "order_issue"; orderId: string; note?: string };

type OrderChatButtonProps = {
  target: OrderChatTarget;
  label: string;
  testId: string;
};

const GENERIC_ERROR = "No pudimos abrir el chat. Prueba de nuevo en unos minutos.";

/**
 * Opens the per-order conversation for a manual delivery or an order issue and
 * navigates to the thread detail. The server authorizes the order and reuses
 * the open conversation idempotently; the button only posts topic + orderId.
 */
export function OrderChatButton({ target, label, testId }: OrderChatButtonProps) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleOpen() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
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
