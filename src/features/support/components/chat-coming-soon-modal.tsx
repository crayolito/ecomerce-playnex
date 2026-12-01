"use client";

import { useEffect, useId, useRef } from "react";

type ChatComingSoonModalProps = {
  open: boolean;
  onClose: () => void;
};

/**
 * Placeholder de chat en vivo.
 * // TODO: conectar con proveedor de chat
 */
export function ChatComingSoonModal({
  open,
  onClose,
}: ChatComingSoonModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();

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

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-bg/80 p-4 sm:items-center"
      role="presentation"
      onClick={onClose}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        className="w-full max-w-md rounded-xl bg-surface p-6 shadow-elevate-lg motion-safe:animate-[pns-panel-in_180ms_cubic-bezier(0.23,1,0.32,1)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={titleId} className="text-lg font-semibold text-text">
          Chat en vivo — próximamente
        </h2>
        <p id={descriptionId} className="mt-2 text-sm text-muted">
          Estamos preparando el chat dentro de la tienda. Mientras tanto,
          escribinos por WhatsApp.
        </p>
        <button
          type="button"
          onClick={onClose}
          className="elevate-interactive mt-6 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-action px-4 py-2 text-sm font-medium text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          Entendido
        </button>
      </div>
    </div>
  );
}
