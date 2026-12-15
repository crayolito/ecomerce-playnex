"use client";

import { useState } from "react";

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
    <div
      data-testid="verify-email-banner"
      role="status"
      className="rounded-xl border border-action/60 bg-surface p-4"
    >
      <p className="text-sm font-semibold text-text">
        Verificá tu correo para vincular tus compras de invitado
      </p>
      <p className="mt-1 text-sm text-muted">
        Te enviamos un enlace a {email}. Podés pedir uno nuevo si venció.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleResend}
          disabled={state === "sending"}
          className="inline-flex min-h-11 items-center rounded-lg bg-action px-4 text-sm font-semibold text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-50"
        >
          {state === "sending" ? "Enviando…" : "Reenviar enlace"}
        </button>
        {state === "sent" ? (
          <p role="status" className="text-sm text-muted">
            Si la cuenta lo necesita, el enlace va en camino.
          </p>
        ) : null}
        {state === "error" ? (
          <p role="alert" className="text-sm text-action-text">
            No pudimos enviar el enlace. Probá de nuevo en unos minutos.
          </p>
        ) : null}
      </div>
    </div>
  );
}
