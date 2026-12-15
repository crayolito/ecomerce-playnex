"use client";

import Link from "next/link";
import { useId, useState, type FormEvent } from "react";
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
      <AccessAccountCard />
      {showGuestEmailForm ? (
        <GuestCheckoutCard
          confirmedEmail={guestEmail}
          onConfirm={onGuestEmailConfirm}
        />
      ) : (
        <p className="rounded-2xl bg-surface p-3.5 text-sm text-muted shadow-elevate-md sm:p-4">
          ¿Comprás como invitado? Te pedimos el correo en el paso del pago.
        </p>
      )}
    </div>
  );
}

function AccessAccountCard() {
  return (
    <section className="rounded-2xl bg-surface p-3.5 shadow-elevate-md sm:p-4">
      <h2 className="text-base font-semibold text-text">
        Accede o crea tu cuenta
      </h2>
      <div className="mt-4 flex flex-col gap-3">
        <button
          type="button"
          onClick={(event) => event.preventDefault()}
          className={OUTLINE_BTN}
        >
          <GoogleGlyph className="text-text" />
          Continuar con Google
        </button>
        <Link href="/login?redirect=/checkout" className={OUTLINE_BTN}>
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
              "min-h-11 w-full scroll-mt-28 rounded-lg border bg-bg px-3 py-2.5 text-sm text-text placeholder:text-muted caret-action",
              "transition-[border-color,filter] duration-150 ease-out",
              "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
              showError ? "border-action" : "border-surface",
            ].join(" ")}
          />
          {showError ? (
            <p id={errorId} role="alert" className="text-xs text-action-text">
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
