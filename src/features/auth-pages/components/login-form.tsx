"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FocusEvent, type FormEvent } from "react";
import type { AuthUiPreviewState } from "../../../../data/auth-pages.types";
import type { ActionErrorShape } from "@/lib/errors/action-error";
import { WordMark } from "@/components/word-mark";
import { useTurnstileChallenge } from "@/components/turnstile";
import { TurnstileSlot } from "../../cuenta/components/turnstile-slot";
import { loginAction } from "../actions/auth-actions";
import { authActionMessage, fieldServerError } from "../lib/action-error-message";
import { getDeviceFingerprint } from "../lib/device-fingerprint";
import { AuthBrandLogo } from "./auth-brand-logo";
import { AuthSupportFooter } from "./auth-support-footer";
import { GoogleAuthButton } from "./google-auth-button";
import { PasswordInput } from "./password-input";

type LoginFormProps = {
  preview: AuthUiPreviewState;
  nextPath?: string;
  turnstileSiteKey?: string | null;
};

function SpinnerIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      aria-hidden="true"
    >
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="currentColor"
        strokeOpacity="0.25"
        strokeWidth="3"
      />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function LoginForm({ preview, nextPath, turnstileSiteKey = null }: LoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [touched, setTouched] = useState({ email: false, password: false });
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState<ActionErrorShape | null>(null);
  const {
    token: turnstileToken,
    setTokenFromWidget,
    resetKey: turnstileResetKey,
    resetAfterResponse: resetCaptchaAfterResponse,
    resetAfterNetworkError: resetCaptchaAfterNetworkError,
  } = useTurnstileChallenge();

  const emailId = useId();
  const passwordId = useId();
  const emailErrorId = `${emailId}-error`;
  const passwordErrorId = `${passwordId}-error`;
  const submitErrorId = useId();

  const emailEmpty = email.trim() === "";
  const passwordEmpty = password.trim() === "";
  const requiredEmpty = emailEmpty || passwordEmpty;
  const captchaRequired = Boolean(turnstileSiteKey);
  const turnstileEmpty = turnstileToken.trim() === "";

  const serverEmailError = fieldServerError(actionError, "email");
  const serverPasswordError = fieldServerError(actionError, "password");

  const emailFieldError =
    preview.showFieldError || (touched.email && emailEmpty) || serverEmailError !== null;
  const passwordFieldError =
    preview.showFieldError || (touched.password && passwordEmpty) || serverPasswordError !== null;

  const serverCaptchaError = fieldServerError(actionError, "turnstileToken");
  const isLoading = preview.showLoading || pending;
  const submitDisabled = requiredEmpty || isLoading || (captchaRequired && turnstileEmpty);
  const showSubmitError = preview.showSubmitError || actionError !== null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTouched({ email: true, password: true });
    setActionError(null);
    if (requiredEmpty || pending || (captchaRequired && turnstileEmpty)) return;

    setPending(true);
    let receivedResponse = false;
    try {
      const deviceFingerprint = await getDeviceFingerprint();
      const result = await loginAction({
        email: email.trim(),
        password,
        deviceFingerprint,
        nextPath: nextPath ?? null,
        turnstileToken: captchaRequired ? turnstileToken.trim() : null,
      });
      receivedResponse = true;
      if (!result.ok) {
        setActionError(result);
        return;
      }
      router.replace(result.redirectTo);
      router.refresh();
    } catch {
      setActionError({
        ok: false,
        error: { code: "NETWORK_ERROR", correlationId: "" },
      });
    } finally {
      if (captchaRequired) {
        if (receivedResponse) resetCaptchaAfterResponse();
        else resetCaptchaAfterNetworkError();
      }
      setPending(false);
    }
  }

  function scrollFieldIntoView(event: FocusEvent<HTMLElement>) {
    const target = event.currentTarget;
    requestAnimationFrame(() => {
      target.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  }

  return (
    <div
      data-testid="login-form"
      className="flex min-h-dvh flex-col justify-center px-6 py-8 pt-10 sm:px-10 sm:py-10"
      style={{ paddingBottom: "max(2.5rem, env(safe-area-inset-bottom))" }}
    >
      <div className="mx-auto w-full max-w-md">
        <div className="mb-6 flex flex-col items-start gap-3 sm:mb-8 sm:gap-4">
          <div className="flex items-center gap-3">
            <AuthBrandLogo />
            <WordMark sizeClassName="text-xl font-semibold tracking-tight" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-text sm:text-3xl">
              Iniciar sesión
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Entrá a tu cuenta de PlayNexStore para seguir comprando y ver tu
              historial.
            </p>
          </div>
        </div>

        <GoogleAuthButton />

        <div className="my-6 flex items-center gap-3" aria-hidden="true">
          <span className="h-px flex-1 bg-surface" />
          <span className="text-xs font-medium uppercase tracking-wide text-muted">
            o con tu correo
          </span>
          <span className="h-px flex-1 bg-surface" />
        </div>
        <p className="sr-only">o con tu correo</p>

        <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={emailId} className="text-sm font-medium text-text">
              Email
              <span className="text-action-text" aria-hidden="true">
                {" "}
                *
              </span>
            </label>
            <input
              id={emailId}
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              placeholder="nombre@ejemplo.com"
              aria-invalid={emailFieldError || undefined}
              aria-describedby={emailFieldError ? emailErrorId : undefined}
              onChange={(event) => setEmail(event.target.value)}
              onFocus={scrollFieldIntoView}
              onBlur={() =>
                setTouched((current) => ({ ...current, email: true }))
              }
              className={[
                "min-h-11 w-full rounded-lg border bg-bg px-3 py-2.5 text-sm text-text placeholder:text-muted caret-action",
                "transition-[border-color,filter] duration-150 ease-out",
                "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
                emailFieldError ? "border-action" : "border-surface",
              ].join(" ")}
            />
            {emailFieldError ? (
              <p
                id={emailErrorId}
                role="alert"
                data-testid="field-error"
                className="text-xs text-action-text"
              >
                {serverEmailError ?? "Este campo es requerido"}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor={passwordId}
                className="text-sm font-medium text-text"
              >
                Contraseña
                <span className="text-action-text" aria-hidden="true">
                  {" "}
                  *
                </span>
              </label>
              <a
                href="/recuperar-contrasena"
                className="inline-flex min-h-11 items-center text-xs font-medium text-action-text transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
              >
                ¿Olvidaste tu contraseña?
              </a>
            </div>
            <PasswordInput
              id={passwordId}
              value={password}
              onChange={setPassword}
              onFocus={scrollFieldIntoView}
              onBlur={() =>
                setTouched((current) => ({ ...current, password: true }))
              }
              placeholder="Tu contraseña"
              showError={passwordFieldError}
              errorId={passwordErrorId}
            />
            <p className="text-xs text-muted">
              ¿Te registraste con Google? Usá el botón «Continuar con Google».
            </p>
            {passwordFieldError ? (
              <p
                id={passwordErrorId}
                role="alert"
                data-testid="field-error"
                className="text-xs text-action-text"
              >
                {serverPasswordError ?? "Este campo es requerido"}
              </p>
            ) : null}
          </div>

          {captchaRequired ? (
            <TurnstileSlot
              siteKey={turnstileSiteKey}
              onToken={setTokenFromWidget}
              resetKey={turnstileResetKey}
              showError={serverCaptchaError !== null}
              errorId="login-captcha-error"
              description="Completá el captcha para entrar."
            />
          ) : null}

          {showSubmitError ? (
            <p
              id={submitErrorId}
              role="alert"
              data-testid="submit-error"
              className="rounded-lg border border-action px-3 py-2 text-sm text-action-text"
            >
              {actionError
                ? authActionMessage(actionError.error.code)
                : "No pudimos iniciar sesión. Revisá tus datos e intentá de nuevo."}
            </p>
          ) : null}

          <button
            type="submit"
            data-testid="submit-button"
            disabled={submitDisabled}
            aria-busy={isLoading || undefined}
            aria-describedby={
              showSubmitError ? submitErrorId : undefined
            }
            className="elevate-interactive inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-action px-4 text-sm font-semibold text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:brightness-100 disabled:hover:transform-none"
          >
            {isLoading ? (
              <>
                <SpinnerIcon className="animate-spin" />
                Ingresando…
              </>
            ) : (
              "Iniciar sesión"
            )}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-muted">
          ¿No tenés cuenta?{" "}
          <Link
            href="/register"
            className="inline-flex min-h-11 items-center font-medium text-action-text transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Registrate
          </Link>
        </p>

        <AuthSupportFooter className="mt-8" />
      </div>
    </div>
  );
}
