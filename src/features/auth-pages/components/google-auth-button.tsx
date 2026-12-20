"use client";

import { useState } from "react";

function GoogleGlyph({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width="18"
      height="18"
      aria-hidden="true"
    >
      <path
        fill="currentColor"
        d="M21.6 12.23c0-.68-.06-1.33-.17-1.96H12v3.71h5.38a4.6 4.6 0 0 1-2 3.02v2.5h3.24c1.9-1.75 2.98-4.33 2.98-7.27z"
        opacity="0.9"
      />
      <path
        fill="currentColor"
        d="M12 22c2.7 0 4.97-.9 6.63-2.5l-3.24-2.5c-.9.6-2.05.96-3.39.96-2.61 0-4.82-1.76-5.61-4.13H3.06v2.59A10 10 0 0 0 12 22z"
        opacity="0.75"
      />
      <path
        fill="currentColor"
        d="M6.39 13.83A6 6 0 0 1 6.08 12c0-.64.11-1.25.31-1.83V7.58H3.06A10 10 0 0 0 2 12c0 1.61.39 3.14 1.06 4.42l3.33-2.59z"
        opacity="0.6"
      />
      <path
        fill="currentColor"
        d="M12 5.88c1.47 0 2.79.5 3.83 1.5l2.87-2.87C16.96 2.87 14.7 2 12 2A10 10 0 0 0 3.06 7.58l3.33 2.59C7.18 7.64 9.39 5.88 12 5.88z"
        opacity="0.85"
      />
    </svg>
  );
}

/**
 * AC-UI-1/2: botón único “Continuar con Google” para login, registro y
 * ajustes. Estado disabled/aria-busy que evita doble submit y navega al start
 * del flujo (nunca llama a Google desde el cliente).
 */
export function GoogleAuthButton({
  intent = "login",
  returnTo,
  className = "",
}: {
  intent?: "login" | "link";
  /** Ruta interna a la que volver tras completar OAuth (ej. `/checkout`). */
  returnTo?: string;
  className?: string;
}) {
  const [pending, setPending] = useState(false);

  function startOAuth() {
    if (pending) return;
    setPending(true);
    if (returnTo) {
      const params = new URLSearchParams({ intent, returnTo });
      window.location.assign(`/api/auth/google/start?${params.toString()}`);
      return;
    }
    window.location.assign(`/api/auth/google/start?intent=${intent}`);
  }

  return (
    <button
      type="button"
      data-testid="google-button"
      onClick={startOAuth}
      disabled={pending}
      aria-busy={pending || undefined}
      className={[
        "elevate-interactive inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg",
        "border border-surface bg-transparent px-4 text-sm font-medium text-text",
        "hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2",
        "focus-visible:outline-offset-2 focus-visible:outline-action",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      ].join(" ")}
    >
      <GoogleGlyph className="text-text" />
      {pending ? "Redirigiendo…" : "Continuar con Google"}
    </button>
  );
}
