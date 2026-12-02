"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { AccountSupportTicketTipo } from "../../../../data/account.types";
import { buildWhatsAppHref, WHATSAPP_PHONE_NUMBER } from "../../../../data/support";
import {
  ACCOUNT_CTA_CLASS,
  ACCOUNT_INPUT_CLASS,
  ACCOUNT_SECONDARY_CTA_CLASS,
} from "../lib/account-ui";

export type CreateTicketPayload = {
  producto: string;
  tipo: AccountSupportTicketTipo;
  descripcion: string;
};

type CreateTicketModalProps = {
  open: boolean;
  productOptions: string[];
  onClose: () => void;
  onCreate: (payload: CreateTicketPayload) => void;
};

const PROBLEM_OPTIONS: { value: AccountSupportTicketTipo; label: string }[] = [
  { value: "cuenta_caida", label: "Cuenta caída" },
  { value: "credenciales_incorrectas", label: "Credenciales incorrectas" },
  { value: "acceso_fallido", label: "Acceso fallido" },
  { value: "otro", label: "Otro" },
];

export function CreateTicketModal({
  open,
  productOptions,
  onClose,
  onCreate,
}: CreateTicketModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const productId = useId();
  const tipoId = useId();
  const descId = useId();

  const [producto, setProducto] = useState(productOptions[0] ?? "");
  const [tipo, setTipo] = useState<AccountSupportTicketTipo>("acceso_fallido");
  const [descripcion, setDescripcion] = useState("");
  const [wasOpen, setWasOpen] = useState(open);

  // Reset form when the modal opens (adjust state during render — React docs).
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setProducto(productOptions[0] ?? "");
      setTipo("acceso_fallido");
      setDescripcion("");
    }
  }

  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const canSubmit = producto.trim() !== "" && descripcion.trim() !== "";

  function handleCreate() {
    if (!canSubmit) return;
    onCreate({
      producto: producto.trim(),
      tipo,
      descripcion: descripcion.trim(),
    });
  }

  function handleWhatsApp() {
    const message = [
      "Hola Playnex, necesito ayuda con un ticket.",
      `Producto: ${producto || "(sin seleccionar)"}`,
      `Tipo: ${PROBLEM_OPTIONS.find((item) => item.value === tipo)?.label ?? tipo}`,
      descripcion.trim() ? `Detalle: ${descripcion.trim()}` : null,
    ]
      .filter(Boolean)
      .join("\n");

    window.open(buildWhatsAppHref(WHATSAPP_PHONE_NUMBER, message), "_blank", "noopener,noreferrer");
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-bg/80 p-4 sm:items-center"
      role="presentation"
      onClick={onClose}
      data-testid="create-ticket-modal-overlay"
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        className="max-h-[min(36rem,calc(100dvh-2rem))] w-full max-w-lg overflow-y-auto overscroll-contain rounded-xl bg-surface p-5 shadow-elevate-lg motion-safe:animate-[pns-panel-in_180ms_cubic-bezier(0.23,1,0.32,1)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action sm:p-6"
        onClick={(event) => event.stopPropagation()}
        data-testid="create-ticket-modal"
      >
        <h2 id={titleId} className="text-lg font-semibold text-text">
          Crear ticket
        </h2>
        <p id={descriptionId} className="mt-2 text-sm text-muted">
          Contanos el producto afectado y el tipo de problema.
        </p>

        <form
          className="mt-5 flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            handleCreate();
          }}
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor={productId} className="text-sm font-medium text-text">
              ¿Qué producto o cuenta tiene el problema?
            </label>
            <select
              id={productId}
              value={producto}
              onChange={(event) => setProducto(event.target.value)}
              className={ACCOUNT_INPUT_CLASS}
            >
              {productOptions.length === 0 ? (
                <option value="">Sin productos en el mock</option>
              ) : (
                productOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={tipoId} className="text-sm font-medium text-text">
              Tipo de problema
            </label>
            <select
              id={tipoId}
              value={tipo}
              onChange={(event) =>
                setTipo(event.target.value as AccountSupportTicketTipo)
              }
              className={ACCOUNT_INPUT_CLASS}
            >
              {PROBLEM_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={descId} className="text-sm font-medium text-text">
              Descripción del problema
            </label>
            <textarea
              id={descId}
              rows={4}
              value={descripcion}
              onChange={(event) => setDescripcion(event.target.value)}
              placeholder="Contanos qué pasó y en qué paso falló."
              className={`${ACCOUNT_INPUT_CLASS} min-h-28 resize-y`}
            />
          </div>

          <div className="mt-1 flex flex-col gap-2 sm:flex-row-reverse sm:justify-start">
            <button
              type="submit"
              disabled={!canSubmit}
              className={`${ACCOUNT_CTA_CLASS} w-full disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100 sm:w-auto`}
              data-testid="create-ticket-submit"
            >
              Crear ticket
            </button>
            <button
              type="button"
              onClick={handleWhatsApp}
              className={`${ACCOUNT_SECONDARY_CTA_CLASS} w-full sm:w-auto`}
              data-testid="create-ticket-whatsapp"
            >
              Contactar por WhatsApp
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
