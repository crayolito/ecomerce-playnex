"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { GoogleAuthButton } from "../../auth-pages/components/google-auth-button";
import { authActionMessage } from "../../auth-pages/lib/action-error-message";

type ProblemBody = { code?: string };

/**
 * AC-SES-3/AC-UI-4: métodos de acceso en `/cuenta/ajustes`. Solo muestra si
 * hay contraseña y si Google está vinculado; nunca el `sub` ni el correo del
 * proveedor. Desvincular exige contraseña y no deja la cuenta sin método.
 */
export function AccessMethods({
  hasPassword,
  googleLinked,
}: {
  hasPassword: boolean;
  googleLinked: boolean;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleUnlink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (currentPassword.length === 0 || pending) return;
    setPending(true);
    setErrorMessage(null);
    try {
      const res = await fetch("/api/auth/google/unlink", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentPassword }),
      });
      if (!res.ok) {
        const problem = (await res.json().catch(() => ({}))) as ProblemBody;
        setErrorMessage(authActionMessage(problem.code ?? ""));
        return;
      }
      setCurrentPassword("");
      setConfirming(false);
      router.refresh();
    } catch {
      setErrorMessage("No pudimos desvincular Google. Revisa tu conexión.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div
      data-testid="access-methods"
      className="flex flex-col gap-4 rounded-xl bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-text">Contraseña</p>
          <p className="text-xs text-muted">
            {hasPassword ? "Configurada" : "No configurada"}
          </p>
        </div>
        {hasPassword ? null : (
          <Link
            href="/recuperar-contrasena"
            className="inline-flex min-h-11 items-center text-sm font-medium text-action-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Crear contraseña
          </Link>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-text">Google</p>
          <p className="text-xs text-muted">
            {googleLinked ? "Vinculado" : "No vinculado"}
          </p>
        </div>
        {googleLinked ? null : <GoogleAuthButton intent="link" />}
      </div>

      {googleLinked && !hasPassword ? (
        <p className="text-xs text-muted">
          Es tu único método de acceso. Crea una contraseña para poder
          desvincular Google.
        </p>
      ) : null}

      {googleLinked && hasPassword ? (
        confirming ? (
          <form
            onSubmit={handleUnlink}
            className="flex flex-col gap-2 border-t border-bg pt-4"
            noValidate
          >
            <label htmlFor="unlink-password" className="text-sm font-medium text-text">
              Confirma tu contraseña para desvincular
            </label>
            <input
              id="unlink-password"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              className="min-h-11 w-full rounded-lg border border-surface bg-bg px-3 py-2.5 text-base text-text placeholder:text-muted sm:text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={pending || currentPassword.length === 0}
                className="inline-flex min-h-11 items-center rounded-lg bg-action px-4 text-sm font-semibold text-text hover:brightness-125 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {pending ? "Desvinculando…" : "Confirmar desvinculación"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirming(false);
                  setCurrentPassword("");
                  setErrorMessage(null);
                }}
                className="inline-flex min-h-11 items-center rounded-lg border border-surface px-4 text-sm font-medium text-text hover:brightness-125"
              >
                Cancelar
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            data-testid="unlink-google"
            onClick={() => setConfirming(true)}
            className="inline-flex min-h-11 w-fit items-center rounded-lg border border-surface px-4 text-sm font-medium text-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Desvincular Google
          </button>
        )
      ) : null}

      {errorMessage ? (
        <p role="alert" className="text-sm text-danger">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
