"use client";

import Link from "next/link";
import { useId, useState, type FormEvent } from "react";
import { GoogleAuthButton } from "@/features/auth-pages/components/google-auth-button";
import { isValidGuestEmail } from "../lib/checkout-discount";

type AccountStepProps = {
  isLoggedIn: boolean;
  sessionEmail: string;
  guestEmail: string | null;
  onGuestEmailConfirm: (email: string) => void;
  onMockSignOut: () => void;
  /**
   * `/checkout` real no pide el correo del invitado acá: se captura en `/checkout/pago`
   * junto al método de pago (design §5.1). `false` muestra solo acceso/invitado.
   */
  showGuestEmailForm?: boolean;
  /** Config OAuth resuelta en servidor; si falta, no se ofrece Google. */
  googleAvailable?: boolean;
};

const OUTLINE_BTN =
  "elevate-interactive inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-surface bg-transparent px-4 text-sm font-medium text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action";

const PRIMARY_BTN =
  "inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-action px-4 py-2.5 text-sm font-medium text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100";

/**
 * Paso de cuenta en checkout — sesión mock o salida como invitado.
 */
export function AccountStep({
  isLoggedIn,
  sessionEmail,
  guestEmail,
  onGuestEmailConfirm,
  onMockSignOut,
  showGuestEmailForm = true,
  googleAvailable = false,
}: AccountStepProps) {
  if (isLoggedIn) {
    return (
      <section
        data-testid="account-step"
        data-state="logged-in"
        className="rounded-2xl bg-surface p-3.5 shadow-elevate-md sm:p-4"
      >
        <p className="text-sm text-text">
          Comprando como{" "}
          <span className="font-medium tabular-nums">{sessionEmail}</span>
        </p>
        <button
          type="button"
          onClick={onMockSignOut}
          className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-action-text transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          ¿No eres tú? Cerrar sesión
        </button>
      </section>
    );
  }

  return (
    <div data-testid="account-step" data-state="guest" className="flex flex-col gap-3">
      <AccessAccountCard googleAvailable={googleAvailable} />
      {showGuestEmailForm ? (
        <GuestCheckoutCard
          confirmedEmail={guestEmail}
          onConfirm={onGuestEmailConfirm}
        />
      ) : (
        <p className="rounded-2xl bg-surface p-3.5 text-sm text-muted shadow-elevate-md sm:p-4">
          Como invitado te pediremos el correo en el paso del pago.
        </p>
      )}
    </div>
  );
}

function AccessAccountCard({
  googleAvailable,
}: {
  googleAvailable: boolean;
}) {
  return (
    <section className="rounded-2xl bg-surface p-3.5 shadow-elevate-md sm:p-4">
      <h2 className="text-base font-semibold text-text">
        Accede o crea tu cuenta
      </h2>
      <div className="mt-4 flex flex-col gap-3">
        {googleAvailable ? (
          <GoogleAuthButton returnTo="/checkout" className={OUTLINE_BTN} />
        ) : null}
        <Link href="/login?next=/checkout" className={OUTLINE_BTN}>
          Ingresa con correo
        </Link>
        <p className="text-sm text-muted">
          ¿No tienes cuenta?{" "}
          <Link
            href="/register?redirect=/checkout"
            className="font-medium text-action-text transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Crea una
          </Link>
        </p>
      </div>
    </section>
  );
}

function GuestCheckoutCard({
  confirmedEmail,
  onConfirm,
}: {
  confirmedEmail: string | null;
  onConfirm: (email: string) => void;
}) {
  const emailId = useId();
  const errorId = `${emailId}-error`;
  const [email, setEmail] = useState(confirmedEmail ?? "");
  const [touched, setTouched] = useState(false);

  const trimmed = email.trim();
  const valid = isValidGuestEmail(trimmed);
  const showError = touched && !valid;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTouched(true);
    if (!valid) return;
    onConfirm(trimmed);
  }

  return (
    <section className="rounded-2xl bg-surface p-3.5 shadow-elevate-md sm:p-4">
      <h2 className="text-base font-semibold text-text">
        Salida como invitado
      </h2>
      <form className="mt-4 flex flex-col gap-3" onSubmit={handleSubmit} noValidate>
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
            name="guestEmail"
            type="email"
            autoComplete="email"
            value={email}
            placeholder="nombre@ejemplo.com"
            aria-invalid={showError || undefined}
            aria-describedby={showError ? errorId : undefined}
            onChange={(event) => setEmail(event.target.value)}
            onBlur={() => setTouched(true)}
            className={[
              "min-h-11 w-full scroll-mt-28 rounded-lg border bg-bg px-3 py-2.5 text-base text-text placeholder:text-muted caret-action sm:text-sm",
              "transition-[border-color,filter] duration-150 ease-out",
              "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
              showError ? "border-danger" : "border-surface",
            ].join(" ")}
          />
          {showError ? (
            <p id={errorId} role="alert" className="text-xs text-danger">
              Ingresa un correo con formato válido
            </p>
          ) : null}
        </div>

        <button type="submit" disabled={!valid} className={PRIMARY_BTN}>
          Continuar como invitado
        </button>

        {confirmedEmail ? (
          <p className="text-xs text-success" role="status">
            Correo confirmado: {confirmedEmail}
          </p>
        ) : null}

        <p className="flex gap-2 text-xs leading-relaxed text-muted">
          <InfoIcon />
          <span>
            Tu producto y las credenciales de acceso se enviarán a este correo
            electrónico.
          </span>
        </p>
      </form>
    </section>
  );
}


function InfoIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="mt-0.5 shrink-0 text-action-text"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 10v6" />
      <path d="M12 7h.01" />
    </svg>
  );
}
