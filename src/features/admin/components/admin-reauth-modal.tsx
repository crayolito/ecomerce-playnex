"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  paymentConfigErrorCopy,
  type PaymentConfigErrorCopy,
  type PaymentReauthScope,
} from "../lib/payment-config-ui";
import {
  ADMIN_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import { requestPaymentConfigReauth } from "../actions/payment-config";
import { AdminCloseIcon } from "./admin-nav-icons";

export type ReauthProofResult = {
  proofId: string;
  expiresAt: string;
  scope: PaymentReauthScope;
};

export type AdminReauthModalProps = {
  open: boolean;
  scope: PaymentReauthScope;
  description: string;
  onClose: () => void;
  onSuccess: (result: ReauthProofResult) => void | Promise<void>;
};

const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Confirmación de contraseña para mutaciones de pagos (AC-PC-08/09/10/11/26).
 * El proof vive solo en memoria del padre; acá nunca se persiste ni se loguea.
 */
export function AdminReauthModal({
  open,
  scope,
  description,
  onClose,
  onSuccess,
}: AdminReauthModalProps) {
  const titleId = useId();
  const descId = useId();
  const passwordId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<PaymentConfigErrorCopy | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = previousOverflow;
      previousFocusRef.current?.focus();
    };
  }, [open]);

  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) {
      setPassword("");
      setError(null);
      setPending(false);
      setCooldown(0);
    }
  }

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((value) => Math.max(0, value - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!pending) onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const nodes = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (node) => node.tabIndex !== -1 && !node.hasAttribute("disabled"),
      );
      if (nodes.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = nodes[0]!;
      const last = nodes[nodes.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, pending, onClose]);

  if (!open) return null;

  const disabled = pending || cooldown > 0 || password.length === 0;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    setPending(true);
    setError(null);
    try {
      const result = await requestPaymentConfigReauth({ password, scope });
      if (!result.ok) {
        const copy = paymentConfigErrorCopy(result.error);
        setError(copy);
        if (copy.retryAfterSec && copy.retryAfterSec > 0) setCooldown(copy.retryAfterSec);
        setPassword("");
        return;
      }
      setPassword("");
      await onSuccess({
        proofId: result.data.proofId,
        expiresAt: result.data.expiresAt,
        scope: result.data.scope as PaymentReauthScope,
      });
    } catch {
      setError(paymentConfigErrorCopy({ code: "PAYMENT_CONFIG_UNAVAILABLE", correlationId: "" }));
    } finally {
      setPending(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex min-h-dvh items-center justify-center bg-bg/80 p-4 transition-opacity duration-150 ease-out motion-reduce:transition-none sm:p-6"
      data-testid="admin-reauth-modal"
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        className="mx-auto w-full max-w-md rounded-2xl border border-surface bg-surface p-5 shadow-elevate-lg outline-none transition-opacity duration-150 ease-out motion-reduce:transition-none sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 id={titleId} className="text-lg font-semibold text-text">
              Confirmá tu contraseña
            </h2>
            <p id={descId} className="text-sm leading-relaxed text-muted">
              {description}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            aria-label="Cerrar confirmación de contraseña"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            <AdminCloseIcon />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <label htmlFor={passwordId} className="flex flex-col gap-1.5 text-sm">
            <span className="text-xs font-medium uppercase tracking-wide text-muted">
              Contraseña de tu cuenta admin
            </span>
            <input
              ref={inputRef}
              id={passwordId}
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={pending}
              aria-invalid={error !== null}
              aria-describedby={error ? `${passwordId}-error` : undefined}
              className={ADMIN_INPUT_CLASS}
            />
          </label>

          {error ? (
            <div
              id={`${passwordId}-error`}
              role="alert"
              className="rounded-lg border border-danger/40 bg-bg px-3 py-2 text-sm text-danger"
            >
              <p className="font-medium">
                {error.code}: {error.title}
              </p>
              {error.detail ? <p className="mt-1 text-text">{error.detail}</p> : null}
              {(error.passwordNotSet || error.code === "PASSWORD_NOT_SET") ? (
                <Link
                  href="/recuperar-contrasena"
                  className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-action-text underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                >
                  Ir a recuperar o crear contraseña
                </Link>
              ) : null}
              {error.correlationId ? (
                <p className="mt-1 text-xs text-muted">ref. {error.correlationId}</p>
              ) : null}
            </div>
          ) : null}

          {cooldown > 0 ? (
            <p role="status" className="text-xs text-muted">
              Podés reintentar en {cooldown} s.
            </p>
          ) : null}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={pending}
              className={ADMIN_SECONDARY_CTA_CLASS}
            >
              Cancelar
            </button>
            <button type="submit" disabled={disabled} className={ADMIN_CTA_CLASS}>
              {pending ? "Verificando…" : "Confirmar y continuar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
