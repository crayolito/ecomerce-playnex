"use client";

import Link from "next/link";
import { useState } from "react";

type ProblemBody = { code?: string; detail?: string };

/**
 * Confirmación de correo (AC-V3/V5): el GET solo muestra el botón; el consumo
 * ocurre en el POST explícito, así un escáner de enlaces no gasta el token.
 */
export function VerifyEmailConfirm({ token }: { token: string | null }) {
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleConfirm() {
    if (!token) return;
    setState("sending");
    setErrorMessage(null);
    try {
      const res = await fetch("/api/account/email-verification/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (!res.ok) {
        const problem = (await res.json().catch(() => ({}))) as ProblemBody;
        setState("error");
        setErrorMessage(
          problem.code === "TOKEN_INVALID"
            ? "El enlace es inválido o ya venció. Pedí uno nuevo desde tu cuenta."
            : problem.detail ?? "No pudimos verificar tu correo.",
        );
        return;
      }
      setState("done");
    } catch {
      setState("error");
      setErrorMessage("No pudimos verificar tu correo. Revisá tu conexión.");
    }
  }

  if (!token) {
    return (
      <p role="alert" className="text-sm text-action-text">
        Falta el enlace de verificación. Abrí el correo que te enviamos.
      </p>
    );
  }

  if (state === "done") {
    return (
      <div className="space-y-3">
        <p role="status" className="text-sm font-medium text-text">
          ¡Listo! Tu correo quedó verificado.
        </p>
        <Link
          href="/login"
          className="inline-flex min-h-11 items-center rounded-lg bg-action px-4 text-sm font-semibold text-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          Iniciar sesión
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={handleConfirm}
        disabled={state === "sending"}
        className="inline-flex min-h-11 items-center rounded-lg bg-action px-4 text-sm font-semibold text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-50"
      >
        {state === "sending" ? "Verificando…" : "Confirmar mi correo"}
      </button>
      {state === "error" && errorMessage ? (
        <p role="alert" className="rounded-lg border border-action px-3 py-2 text-sm text-action-text">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
