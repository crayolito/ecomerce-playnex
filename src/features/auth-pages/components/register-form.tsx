"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FocusEvent, type FormEvent } from "react";
import { getDefaultCountry } from "../../../../data/auth-pages";
import type {
  AuthUiPreviewState,
  CountryOption,
} from "../../../../data/auth-pages.types";
import type { ActionErrorShape } from "@/lib/errors/action-error";
import { WordMark } from "@/components/word-mark";
import { Button } from "@/components/ui/button";
import { Field, Input, inputClassName } from "@/components/ui/field";
import { useTurnstileChallenge } from "@/components/turnstile";
import { registerAction } from "../actions/auth-actions";
import { authActionMessage, fieldServerError } from "../lib/action-error-message";
import { getDeviceFingerprint } from "../lib/device-fingerprint";
import { AuthBackHomeLink } from "./auth-back-home-link";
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
  const router = useRouter();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [dialCode, setDialCode] = useState(
    () => getDefaultCountry(countries, defaultCountryCode).dialCode,
  );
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
      const national = phone.trim();
      const result = await registerAction({
        fullName: name.trim(),
        email: email.trim(),
        phone: national ? `${dialCode}${national}` : undefined,
        password,
        turnstileToken: turnstileToken.trim(),
        deviceFingerprint,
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
      className="flex min-h-dvh flex-col justify-center px-6 py-8 pt-10 sm:px-10 sm:py-12"
      style={{ paddingBottom: "max(2.5rem, env(safe-area-inset-bottom))" }}
    >
      <div className="mx-auto w-full max-w-md">
        <AuthBackHomeLink className="-ml-1 mb-2" />
        <div className="mb-8 flex flex-col items-start gap-4">
          <div className="flex items-center gap-3">
            <AuthBrandLogo />
            <WordMark sizeClassName="text-xl font-semibold tracking-tight" />
          </div>
          <div>
            <h1 className="text-h1 font-bold tracking-tight text-text">
              Crear cuenta
            </h1>
            <p className="mt-2 text-base leading-relaxed text-muted">
              Compra más rápido y guarda tu historial de pedidos.
            </p>
          </div>
        </div>

        <GoogleAuthButton />
        <div className="my-6 flex items-center gap-3" aria-hidden="true">
          <span className="h-px flex-1 bg-white/15" />
          <span className="text-sm font-medium text-muted">
            o con tu correo
          </span>
          <span className="h-px flex-1 bg-white/15" />
        </div>
        <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
          <Field label="Nombre" htmlFor={nameId} required>
            <Input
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
            />
            {nameFieldError ? (
              <p
                id={nameErrorId}
                role="alert"
                data-testid="field-error"
                className="text-sm text-danger"
              >
                {serverNameError ?? "Completa este campo para continuar."}
              </p>
            ) : null}
          </Field>

          <Field label="Teléfono" htmlFor={phoneId} required>
            <PhoneInput
              id={phoneId}
              countries={countries}
              defaultCountryCode={defaultCountryCode}
              phone={phone}
              onPhoneChange={setPhone}
              onCountryChange={(country) => setDialCode(country.dialCode)}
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
                className="text-sm text-danger"
              >
                {serverPhoneError ?? "Completa este campo para continuar."}
              </p>
            ) : null}
          </Field>

          <Field label="Correo electrónico" htmlFor={emailId} required>
            <Input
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
            />
            {emailFieldError ? (
              <p
                id={emailErrorId}
                role="alert"
                data-testid="field-error"
                className="text-sm text-danger"
              >
                {serverEmailError ?? "Completa este campo para continuar."}
              </p>
            ) : null}
          </Field>

          <Field label="Contraseña" htmlFor={passwordId} required>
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
              placeholder="Crea una contraseña"
              showError={passwordFieldError}
              errorId={passwordErrorId}
            />
            <p className="text-sm text-muted">
              ¿Te registraste con Google? Usa el botón «Continuar con Google».
            </p>
            {passwordFieldError ? (
              <p
                id={passwordErrorId}
                role="alert"
                data-testid="field-error"
                className="text-sm text-danger"
              >
                {serverPasswordError ?? "Completa este campo para continuar."}
              </p>
            ) : null}
          </Field>

          <TurnstileSlot
            siteKey={turnstileSiteKey}
            onToken={setTokenFromWidget}
            resetKey={turnstileResetKey}
            showError={serverCaptchaError !== null}
            errorId="register-captcha-error"
            description="Completa el captcha para crear tu cuenta."
          />

          {showSubmitError ? (
            <p
              id={submitErrorId}
              role="alert"
              data-testid="submit-error"
              className="rounded-md border border-danger/60 bg-surface px-3 py-2 text-sm text-danger"
            >
              {actionError
                ? authActionMessage(actionError.error.code)
                : "No pudimos crear la cuenta. Revisa los datos e intenta de nuevo."}
            </p>
          ) : null}

          <Button
            type="submit"
            data-testid="submit-button"
            disabled={submitDisabled}
            aria-busy={isLoading || undefined}
            aria-describedby={
              showSubmitError ? submitErrorId : undefined
            }
            className="w-full"
          >
            {isLoading ? (
              <>
                <SpinnerIcon className="animate-spin" />
                Creando cuenta…
              </>
            ) : (
              "Crear cuenta"
            )}
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-muted">
          ¿Ya tienes cuenta?{" "}
          <Link
            href="/login"
            className="inline-flex min-h-11 items-center font-medium text-action-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Inicia sesión
          </Link>
        </p>

        <AuthSupportFooter className="mt-8" />
      </div>
    </div>
  );
}
