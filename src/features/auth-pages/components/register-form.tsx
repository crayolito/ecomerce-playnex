"use client";

import Link from "next/link";
import { useId, useState, type FocusEvent, type FormEvent } from "react";
import type {
  AuthUiPreviewState,
  CountryOption,
} from "../../../../data/auth-pages.types";
import type { ActionErrorShape } from "@/lib/errors/action-error";
import { WordMark } from "@/components/word-mark";
import { useTurnstileChallenge } from "@/components/turnstile";
import { registerAction } from "../actions/auth-actions";
import { authActionMessage, fieldServerError } from "../lib/action-error-message";
import { getDeviceFingerprint } from "../lib/device-fingerprint";
import { AuthBrandLogo } from "./auth-brand-logo";
import { AuthSupportFooter } from "./auth-support-footer";
import { GoogleAuthButton } from "./google-auth-button";
import { PasswordInput } from "./password-input";
import { PhoneInput } from "./phone-input";
import { TurnstileSlot } from "../../cuenta/components/turnstile-slot";

type RegisterFormProps = {
  preview: AuthUiPreviewState;
  countries: CountryOption[];
  defaultCountryCode: string;
  turnstileSiteKey: string | null;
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

export function RegisterForm({
  preview,
  countries,
  defaultCountryCode,
  turnstileSiteKey,
}: RegisterFormProps) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const {
    token: turnstileToken,
    setTokenFromWidget,
    resetKey: turnstileResetKey,
    resetAfterResponse: resetCaptchaAfterResponse,
    resetAfterNetworkError: resetCaptchaAfterNetworkError,
  } = useTurnstileChallenge();
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState<ActionErrorShape | null>(null);
  const [succeeded, setSucceeded] = useState(false);
  const [touched, setTouched] = useState({
    name: false,
    phone: false,
    email: false,
    password: false,
  });

  const nameId = useId();
  const phoneId = useId();
  const emailId = useId();
  const passwordId = useId();
  const nameErrorId = `${nameId}-error`;
  const phoneErrorId = `${phoneId}-error`;
  const emailErrorId = `${emailId}-error`;
  const passwordErrorId = `${passwordId}-error`;
  const submitErrorId = useId();

  const nameEmpty = name.trim() === "";
  const phoneEmpty = phone.trim() === "";
  const emailEmpty = email.trim() === "";
  const passwordEmpty = password.trim() === "";
  const requiredEmpty =
    nameEmpty || phoneEmpty || emailEmpty || passwordEmpty;

  const serverNameError = fieldServerError(actionError, "fullName");
  const serverPhoneError = fieldServerError(actionError, "phone");
  const serverEmailError = fieldServerError(actionError, "email");
  const serverPasswordError = fieldServerError(actionError, "password");
  const serverCaptchaError = fieldServerError(actionError, "turnstileToken");

  const nameFieldError =
    preview.showFieldError || (touched.name && nameEmpty) || serverNameError !== null;
  const phoneFieldError =
    preview.showFieldError || (touched.phone && phoneEmpty) || serverPhoneError !== null;
  const emailFieldError =
    preview.showFieldError || (touched.email && emailEmpty) || serverEmailError !== null;
  const passwordFieldError =
    preview.showFieldError || (touched.password && passwordEmpty) || serverPasswordError !== null;

  const turnstileEmpty = turnstileToken.trim() === "";
  const isLoading = preview.showLoading || pending;
  const submitDisabled = requiredEmpty || turnstileEmpty || isLoading;
  const showSubmitError = preview.showSubmitError || actionError !== null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTouched({
      name: true,
      phone: true,
      email: true,
      password: true,
    });
    setActionError(null);
    if (requiredEmpty || turnstileEmpty || pending) return;

    setPending(true);
    let receivedResponse = false;
    try {
      const deviceFingerprint = await getDeviceFingerprint();
      const result = await registerAction({
        fullName: name.trim(),
        email: email.trim(),
        phone: phone.trim() || undefined,
        password,
        turnstileToken: turnstileToken.trim(),
        deviceFingerprint,
      });
      receivedResponse = true;
      if (!result.ok) {
        setActionError(result);
        return;
      }
      setSucceeded(true);
    } catch {
      setActionError({
        ok: false,
        error: { code: "NETWORK_ERROR", correlationId: "" },
      });
    } finally {
      if (receivedResponse) resetCaptchaAfterResponse();
      else resetCaptchaAfterNetworkError();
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
      data-testid="register-form"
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
              Registrarse
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Creá tu cuenta en PlayNexStore para comprar más rápido y guardar
              tu historial.
            </p>
          </div>
        </div>

        {succeeded ? (
          <div
            data-testid="register-success"
            role="status"
            className="rounded-lg border border-surface p-4"
          >
            <h2 className="text-lg font-semibold text-text">Revisá tu correo</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Te enviamos un enlace para verificar tu cuenta. Cuando lo
              confirmes, podés iniciar sesión.
            </p>
            <Link
              href="/login"
              className="mt-4 inline-flex min-h-11 items-center font-medium text-action-text transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              Ir a iniciar sesión
            </Link>
          </div>
        ) : (
        <>
        <GoogleAuthButton />
        <div className="my-6 flex items-center gap-3" aria-hidden="true">
          <span className="h-px flex-1 bg-surface" />
          <span className="text-xs font-medium uppercase tracking-wide text-muted">
            o con tu correo
          </span>
          <span className="h-px flex-1 bg-surface" />
        </div>
        <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={nameId} className="text-sm font-medium text-text">
              Nombre
              <span className="text-action-text" aria-hidden="true">
                {" "}
                *
              </span>
            </label>
            <input
              id={nameId}
              name="name"
              type="text"
              autoComplete="name"
              value={name}
              placeholder="Tu nombre"
              aria-invalid={nameFieldError || undefined}
              aria-describedby={nameFieldError ? nameErrorId : undefined}
              onChange={(event) => setName(event.target.value)}
              onFocus={scrollFieldIntoView}
              onBlur={() =>
                setTouched((current) => ({ ...current, name: true }))
              }
              className={[
                "min-h-11 w-full rounded-lg border bg-bg px-3 py-2.5 text-sm text-text placeholder:text-muted caret-action",
                "transition-[border-color,filter] duration-150 ease-out",
                "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
                nameFieldError ? "border-action" : "border-surface",
              ].join(" ")}
            />
            {nameFieldError ? (
              <p
                id={nameErrorId}
                role="alert"
                data-testid="field-error"
                className="text-xs text-action-text"
              >
                {serverNameError ?? "Este campo es requerido"}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={phoneId} className="text-sm font-medium text-text">
              Teléfono
              <span className="text-action-text" aria-hidden="true">
                {" "}
                *
              </span>
            </label>
            <PhoneInput
              id={phoneId}
              countries={countries}
              defaultCountryCode={defaultCountryCode}
              phone={phone}
              onPhoneChange={setPhone}
              onFocus={scrollFieldIntoView}
              onBlur={() =>
                setTouched((current) => ({ ...current, phone: true }))
              }
              showError={phoneFieldError}
              errorId={phoneErrorId}
            />
            {phoneFieldError ? (
              <p
                id={phoneErrorId}
                role="alert"
                data-testid="field-error"
                className="text-xs text-action-text"
              >
                {serverPhoneError ?? "Este campo es requerido"}
              </p>
            ) : null}
          </div>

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
            <PasswordInput
              id={passwordId}
              name="password"
              value={password}
              autoComplete="new-password"
              onChange={setPassword}
              onFocus={scrollFieldIntoView}
              onBlur={() =>
                setTouched((current) => ({ ...current, password: true }))
              }
              placeholder="Creá una contraseña"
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

          <TurnstileSlot
            siteKey={turnstileSiteKey}
            onToken={setTokenFromWidget}
            resetKey={turnstileResetKey}
            showError={serverCaptchaError !== null}
            errorId="register-captcha-error"
            description="Completá el captcha para crear tu cuenta."
          />

          {showSubmitError ? (
            <p
              id={submitErrorId}
              role="alert"
              data-testid="submit-error"
              className="rounded-lg border border-action px-3 py-2 text-sm text-action-text"
            >
              {actionError
                ? authActionMessage(actionError.error.code)
                : "No pudimos crear la cuenta. Revisá los datos e intentá de nuevo."}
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
                Creando cuenta…
              </>
            ) : (
              "Registrarse"
            )}
          </button>
        </form>
        </>
        )}

        <p className="mt-6 text-center text-sm text-muted">
          ¿Ya tenés cuenta?{" "}
          <Link
            href="/login"
            className="inline-flex min-h-11 items-center font-medium text-action-text transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Iniciá sesión
          </Link>
        </p>

        <AuthSupportFooter className="mt-8" />
      </div>
    </div>
  );
}
