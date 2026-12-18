"use client";

import { useEffect, useId, useRef } from "react";
import { ADMIN_CTA_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";

type AdminUnsavedChangesGuardProps = {
  open: boolean;
  busy: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onStay: () => void;
};

/**
 * Modal de cambios sin guardar: Guardar / Descartar / Seguir editando.
 * Escape = seguir editando. Presentación pura; la lógica vive en el hook.
 */
export function AdminUnsavedChangesGuard({
  open,
  busy,
  onSave,
  onDiscard,
  onStay,
}: AdminUnsavedChangesGuardProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!busy) onStay();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, busy, onStay]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex min-h-dvh items-center justify-center bg-bg/80 p-4 sm:p-6"
      data-testid="admin-unsaved-changes-guard"
      role="presentation"
    >
      <div
        ref={panelRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        className="w-full max-w-md rounded-xl bg-surface p-5 shadow-elevate-lg outline-none"
      >
        <h2 id={titleId} className="text-lg font-semibold tracking-tight text-text">
          Cambios sin guardar
        </h2>
        <p id={descriptionId} className="mt-2 text-sm text-muted">
          Si salís ahora se pierden los cambios. Guardá el borrador o descartalos.
        </p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className={ADMIN_SECONDARY_CTA_CLASS}
            disabled={busy}
            onClick={onStay}
          >
            Seguir editando
          </button>
          <button
            type="button"
            className={ADMIN_SECONDARY_CTA_CLASS}
            disabled={busy}
            onClick={onDiscard}
          >
            Descartar
          </button>
          <button
            type="button"
            className={ADMIN_CTA_CLASS}
            disabled={busy}
            onClick={onSave}
          >
            {busy ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </div>
    </div>
  );
}
