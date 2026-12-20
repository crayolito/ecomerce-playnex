"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/surface";

type VerifyEmailBannerProps = {
  email: string;
};

/**
 * Aviso de correo sin verificar (AC-P2/AC-V2): solo informa y permite reenviar.
 * El vínculo de pedidos de invitado queda gateado por esta verificación (D1).
 */
export function VerifyEmailBanner({ email }: VerifyEmailBannerProps) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");

  async function handleResend() {
    setState("sending");
    try {
      const res = await fetch("/api/account/email-verification/resend", {
        method: "POST",
        headers: { "content-type": "application/json" },
      });
      if (!res.ok) {
        setState("error");
        return;
      }
      const body = (await res.json()) as { data?: { alreadyVerified?: boolean } };
      if (body.data?.alreadyVerified) {
        setState("sent");
        return;
      }
      setState("sent");
    } catch {
      setState("error");
    }
  }

  return (
    <div data-testid="verify-email-banner" role="status">
      <Panel as="div">
        <p className="text-sm font-semibold text-text">
          Verifica tu correo para vincular tus compras de invitado
        </p>
        <p className="mt-1 text-sm text-muted">
          Te enviamos un enlace a {email}. Puedes pedir uno nuevo si venció.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button
            type="button"
            onClick={handleResend}
            disabled={state === "sending"}
            variant="primary"
            size="md"
          >
            {state === "sending" ? "Enviando…" : "Reenviar enlace"}
          </Button>
          {state === "sent" ? (
            <p role="status" className="text-sm text-muted">
              Si la cuenta lo necesita, el enlace va en camino.
            </p>
          ) : null}
          {state === "error" ? (
            <p role="alert" className="text-sm text-danger">
              No pudimos enviar el enlace. Prueba de nuevo en unos minutos.
            </p>
          ) : null}
        </div>
      </Panel>
    </div>
  );
}
