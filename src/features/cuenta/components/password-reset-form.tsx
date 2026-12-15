"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { accountErrorCopy } from "../lib/account-error-copy";
import { useTurnstileChallenge } from "@/components/turnstile";
import { TurnstileSlot } from "./turnstile-slot";

type ProblemBody = { code?: string };

/**
 * Recuperación de contraseña (U5/AC-R1…R8):
 * - sin `token`: solicitud genérica (misma respuesta exista o no la cuenta);
 * - con `token`: nueva contraseña; el POST crea sesión y redirige a `/cuenta`.
 */
export function PasswordResetForm({
  token,
  turnstileSiteKey,
}: {
  token: string | null;
  turnstileSiteKey: string | null;
}) {
  return token ? (
    <CompleteResetForm token={token} />
  ) : (
    <RequestResetForm siteKey={turnstileSiteKey} />
  );
}

const inputClass =
  "min-h-11 w-full rounded-lg border border-surface bg-bg px-3 py-2.5 text-sm text-text placeholder:text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action";

function RequestResetForm({ siteKey }: { siteKey: string | null }) {
  const emailId = useId();
  const [email, setEmail] = useState("");
  const {
    token: turnstileToken,
    setTokenFromWidget,
    resetKey: turnstileResetKey,
    resetAfterResponse: resetCaptchaAfterResponse,
    resetAfterNetworkError: resetCaptchaAfterNetworkError,
  } = useTurnstileChallenge();
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || turnstileToken === "") return;
    setPending(true);
    setErrorMessage(null);
    setErrorCode(undefined);
    let receivedResponse = false;
    try {
      const res = await fetch("/api/auth/password-reset/request", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim(), turnstileToken }),
      });
      receivedResponse = true;
      if (!res.ok) {
        const problem = (await res.json().catch(() => ({}))) as ProblemBody;
        setErrorCode(problem.code);
        setErrorMessage(accountErrorCopy(problem.code));
        return;
      }
      setSent(true);
    } catch {
      setErrorCode(undefined);
      setErrorMessage("No pudimos procesar la solicitud. Revisá tu conexión.");
    } finally {
      if (receivedResponse) resetCaptchaAfterResponse();
      else resetCaptchaAfterNetworkError();
      setPending(false);
    }
  }

  if (sent) {
    return (
      <div className="space-y-3">
        <p role="status" className="text-sm text-text">
          Si existe una cuenta con ese correo, te enviamos un enlace para
          restablecer la contraseña. Revisá también el spam.
        </p>
        <Link
          href="/login"
          className="inline-flex min-h-11 items-center text-sm font-medium text-action-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          Volver a iniciar sesión
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={emailId} className="text-sm font-medium text-text">
          Email
        </label>
        <input
          id={emailId}
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="nombre@ejemplo.com"
          className={inputClass}
        />
      </div>
      <p className="text-xs text-muted">
        ¿Te registraste con Google? Usá el botón «Continuar con Google» en el
        inicio de sesión.
      </p>
      <TurnstileSlot
        siteKey={siteKey}
        onToken={setTokenFromWidget}
        resetKey={turnstileResetKey}
        showError={errorCode === "CAPTCHA_FAILED"}
        errorId="reset-captcha-error"
        description="Completá el captcha para pedir el enlace."
      />
      {errorMessage ? (
        <p role="alert" className="rounded-lg border border-action px-3 py-2 text-sm text-action-text">
          {errorMessage}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending || email.trim() === "" || turnstileToken === ""}
        className="inline-flex min-h-11 items-center justify-center rounded-lg bg-action px-4 text-sm font-semibold text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-50"
      >
        {pending ? "Enviando…" : "Enviar enlace"}
      </button>
    </form>
  );
}

function CompleteResetForm({ token }: { token: string }) {
  const router = useRouter();
  const passwordId = useId();
  const repeatId = useId();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mismatch = repeat.length > 0 && repeat !== password;
  const disabled = pending || password.length < 8 || password !== repeat;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    setPending(true);
    setErrorMessage(null);
    try {
      const res = await fetch("/api/auth/password-reset/complete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, newPassword: password }),
      });
      if (!res.ok) {
        const problem = (await res.json().catch(() => ({}))) as ProblemBody;
        setErrorMessage(accountErrorCopy(problem.code));
        return;
      }
      router.replace("/cuenta");
      router.refresh();
    } catch {
      setErrorMessage("No pudimos cambiar la contraseña. Revisá tu conexión.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={passwordId} className="text-sm font-medium text-text">
          Contraseña nueva
        </label>
        <input
          id={passwordId}
          type="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={128}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className={inputClass}
        />
        <p className="text-xs text-muted">Entre 8 y 128 caracteres.</p>
      </div>
      <p className="text-xs text-muted">
        ¿Te registraste con Google? Usá el botón «Continuar con Google» en el
        inicio de sesión.
      </p>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={repeatId} className="text-sm font-medium text-text">
          Repetí la contraseña
        </label>
        <input
          id={repeatId}
          type="password"
          autoComplete="new-password"
          value={repeat}
          onChange={(event) => setRepeat(event.target.value)}
          aria-invalid={mismatch || undefined}
          className={inputClass}
        />
        {mismatch ? (
          <p role="alert" className="text-xs text-action-text">
            Las contraseñas no coinciden.
          </p>
        ) : null}
      </div>
      {errorMessage ? (
        <p role="alert" className="rounded-lg border border-action px-3 py-2 text-sm text-action-text">
          {errorMessage}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={disabled}
        className="inline-flex min-h-11 items-center justify-center rounded-lg bg-action px-4 text-sm font-semibold text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-50"
      >
        {pending ? "Cambiando…" : "Cambiar contraseña"}
      </button>
    </form>
  );
}
