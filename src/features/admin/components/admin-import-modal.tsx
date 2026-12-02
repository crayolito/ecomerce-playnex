"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  ADMIN_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import { AdminCloseIcon } from "./admin-nav-icons";
import { ADMIN_ICON_BTN_CLASS } from "../lib/admin-ui";

type AdminImportModalProps = {
  open: boolean;
  onClose: () => void;
  onSubmit: (lineCount: number) => void;
};

/**
 * Modal mock de importación CSV/textarea.
 * No parsea archivo real: cuenta líneas no vacías y dispara onSubmit.
 */
export function AdminImportModal({
  open,
  onClose,
  onSubmit,
}: AdminImportModalProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [text, setText] = useState("");
  const [wasOpen, setWasOpen] = useState(open);

  // Reset textarea when the modal opens (adjust state during render).
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setText("");
  }

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus();
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  function countLines(value: string): number {
    return value
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean).length;
  }

  function handleFileChange(file: File | null) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === "string" ? reader.result : "";
      setText(content);
    };
    reader.readAsText(file);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="admin-import-modal"
    >
      <button
        type="button"
        aria-label="Cerrar modal"
        className="absolute inset-0 bg-bg/80"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        className="relative z-10 flex max-h-[min(36rem,calc(100dvh-2rem))] w-full max-w-lg flex-col gap-4 overflow-y-auto overscroll-contain rounded-xl border border-surface bg-surface p-5 shadow-elevate-lg outline-none motion-safe:animate-[pns-panel-in_200ms_cubic-bezier(0.23,1,0.32,1)]"
      >
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2
              id={titleId}
              className="text-base font-semibold text-text sm:text-lg"
            >
              Importar códigos
            </h2>
            <p className="mt-1 text-sm text-muted">
              Pegá un código por línea o cargá un CSV. Mock: no se procesa el
              archivo real.
            </p>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={onClose}
            className={ADMIN_ICON_BTN_CLASS}
          >
            <AdminCloseIcon className="h-5 w-5" />
          </button>
        </div>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium uppercase tracking-wide text-muted">
            Archivo CSV (opcional)
          </span>
          <input
            type="file"
            accept=".csv,text/csv,text/plain"
            onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
            className="block w-full text-sm text-muted file:mr-3 file:min-h-11 file:rounded-lg file:border-0 file:bg-bg file:px-3 file:py-2.5 file:text-sm file:font-medium file:text-text"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium uppercase tracking-wide text-muted">
            Códigos
          </span>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={8}
            placeholder={"CODIGO-001\nCODIGO-002\nCODIGO-003"}
            className={`${ADMIN_INPUT_CLASS} resize-y font-mono text-xs`}
          />
        </label>

        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className={ADMIN_SECONDARY_CTA_CLASS}
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => onSubmit(countLines(text))}
            className={ADMIN_CTA_CLASS}
            disabled={countLines(text) === 0}
          >
            Importar ({countLines(text)})
          </button>
        </div>
      </div>
    </div>
  );
}
