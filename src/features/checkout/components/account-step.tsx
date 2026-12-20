"use client";

import Link from "next/link";
import { useId, useState, type FormEvent } from "react";
import { Button, buttonClassName } from "@/components/ui/button";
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

const OUTLINE_BTN = buttonClassName("outline", "md", "w-full");

const PANEL_CLASS = "rounded-lg border border-white/10 bg-surface p-4 shadow-elevate-sm sm:p-5";

/**
 * Paso de cuenta en checkout (dirección de arte → §5 Panel): jerarquía clara
 * entre tener cuenta (Google o correo) y comprar como invitado.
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
        className={PANEL_CLASS}
      >
        <h2 className="text-h3 font-semibold text-text">Tu cuenta</h2>
        <p className="mt-2 text-sm text-muted">
          Comprando como{" "}
          <span className="font-medium text-text tabular-nums">{sessionEmail}</span>
        </p>
        <button
          type="button"
          onClick={onMockSignOut}
          className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-action-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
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
        <p className={`${PANEL_CLASS} text-sm text-muted`}>
          Como invitado te pediremos el correo en el paso del pago.
        </p>
      )}
    </div>
  );
}

function AccessAccountCard({ googleAvailable }: { googleAvailable: boolean }) {
  return (
    <section className={PANEL_CLASS}>
      <h2 className="text-h3 font-semibold text-text">Entra o crea tu cuenta</h2>
      <p className="mt-1 text-sm text-muted">
        Guarda tus pedidos y paga con saldo de la tienda.
      </p>
      <div className="mt-4 flex flex-col gap-3">
        {googleAvailable ? (
          <GoogleAuthButton returnTo="/checkout" className={OUTLINE_BTN} />
        ) : null}
        <Link href="/login?next=/checkout" className={OUTLINE_BTN}>
          Entrar con correo
        </Link>
        <p className="text-sm text-muted">
          ¿No tienes cuenta?{" "}
          <Link
            href="/register?redirect=/checkout"
            className="font-medium text-action-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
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
    <section className={PANEL_CLASS}>
      <h2 className="text-h3 font-semibold text-text">Comprar como invitado</h2>
      <form className="mt-4 flex flex-col gap-3" onSubmit={handleSubmit} noValidate>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={emailId} className="text-sm font-medium text-text">
            Correo electrónico
            <span className="text-danger" aria-hidden="true">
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
              "min-h-11 w-full scroll-mt-28 rounded-md border bg-bg px-3 py-2 text-base text-text placeholder:text-muted caret-action sm:text-sm",
              "transition-[border-color] duration-150 ease-out motion-reduce:transition-none",
              "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
              showError ? "border-danger" : "border-white/15",
            ].join(" ")}
          />
          {showError ? (
            <p id={errorId} role="alert" className="text-sm text-danger">
              Ingresa un correo con formato válido
            </p>
          ) : null}
        </div>

        <Button type="submit" disabled={!valid} className="w-full">
          Continuar como invitado
        </Button>

        {confirmedEmail ? (
          <p className="text-sm text-success" role="status">
            Correo confirmado: {confirmedEmail}
          </p>
        ) : null}

        <p className="text-sm leading-relaxed text-muted">
          Tu producto y las credenciales de acceso se enviarán a este correo
          electrónico.
        </p>
      </form>
    </section>
  );
}
