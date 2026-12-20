"use client";

import { useId, useState, type FormEvent } from "react";
import { accountErrorCopy } from "../lib/account-error-copy";

type ProblemBody = { code?: string };

/**
 * Cambio de contraseña (U12, D6): exige la actual y revoca las demás sesiones.
 * La política (8..128) también se valida en el servidor; acá solo se da feedback.
 */
export function PasswordForm({ hasPassword = true }: { hasPassword?: boolean }) {
  const currentId = useId();
  const newId = useId();
  const repeatId = useId();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [repeatPassword, setRepeatPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<"idle" | "saved" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // AC-REC-4/AC-SES-3: sin contraseña no se "cambia" la actual; se crea desde
  // el correo de recuperación. Todos los hooks ya corrieron.
  if (!hasPassword) {
    return (
      <p className="text-sm text-muted">
        Tu cuenta usa Google y todavía no tiene contraseña. Crea una desde{" "}
        <a
          href="/recuperar-contrasena"
          className="font-medium text-action-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          recuperar contraseña
        </a>
        .
      </p>
    );
  }

  const tooShort = newPassword.length > 0 && newPassword.length < 8;
  const mismatch = repeatPassword.length > 0 && repeatPassword !== newPassword;
  const disabled =
    pending ||
    currentPassword.length === 0 ||
    newPassword.length < 8 ||
    newPassword !== repeatPassword;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    setPending(true);
    setStatus("idle");
    setErrorMessage(null);
    try {
      const res = await fetch("/api/account/password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (!res.ok) {
        const problem = (await res.json().catch(() => ({}))) as ProblemBody;
        setStatus("error");
        setErrorMessage(accountErrorCopy(problem.code));
        return;
      }
      setStatus("saved");
      setCurrentPassword("");
      setNewPassword("");
      setRepeatPassword("");
    } catch {
      setStatus("error");
      setErrorMessage("No pudimos cambiar la contraseña. Revisa tu conexión.");
    } finally {
      setPending(false);
    }
  }

  const inputClass =
    "min-h-11 w-full rounded-lg border border-surface bg-bg px-3 py-2.5 text-base text-text placeholder:text-muted sm:text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action";

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={currentId} className="text-sm font-medium text-text">
          Contraseña actual
        </label>
        <input
          id={currentId}
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
          className={inputClass}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={newId} className="text-sm font-medium text-text">
          Contraseña nueva
        </label>
        <input
          id={newId}
          type="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={128}
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
          aria-invalid={tooShort || undefined}
          className={inputClass}
        />
        <p className="text-xs text-muted">Entre 8 y 128 caracteres.</p>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={repeatId} className="text-sm font-medium text-text">
          Repetí la contraseña nueva
        </label>
        <input
          id={repeatId}
          type="password"
          autoComplete="new-password"
          value={repeatPassword}
          onChange={(event) => setRepeatPassword(event.target.value)}
          aria-invalid={mismatch || undefined}
          className={inputClass}
        />
        {mismatch ? (
          <p role="alert" className="text-xs text-danger">
            Las contraseñas no coinciden.
          </p>
        ) : null}
      </div>

      {status === "error" && errorMessage ? (
        <p role="alert" className="rounded-lg border border-danger px-3 py-2 text-sm text-danger">
          {errorMessage}
        </p>
      ) : null}
      {status === "saved" ? (
        <p role="status" className="text-sm text-muted">
          Contraseña actualizada. Cerramos el resto de tus sesiones.
        </p>
      ) : null}

      <button
        type="submit"
        disabled={disabled}
        className="inline-flex min-h-11 w-fit items-center rounded-lg bg-action px-4 text-sm font-semibold text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-50"
      >
        {pending ? "Cambiando…" : "Cambiar contraseña"}
      </button>
    </form>
  );
}
