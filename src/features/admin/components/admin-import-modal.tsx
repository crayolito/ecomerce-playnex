"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ConfigAlert } from "./admin-config-cards";
import { AdminCloseIcon } from "./admin-nav-icons";
import {
  ADMIN_CTA_CLASS,
  ADMIN_ICON_BTN_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";

export type ImportVariantOption = { variantId: string; label: string };

export type ImportSubmitInput = { variantId: string; text: string; filename?: string };

type ImportRejection = { row: number; reason: string; detail?: string };

type ImportOutcome =
  | { ok: true; data: { total: number; valid: number; rejected: number; errors: ImportRejection[] } }
  | { ok: false; error: { code: string; correlationId: string } };

type AdminImportModalProps = {
  open: boolean;
  onClose: () => void;
  variants: ImportVariantOption[];
  onSubmit: (input: ImportSubmitInput) => Promise<ImportOutcome>;
};

const MAX_LISTED_REJECTIONS = 50;

function countUnits(value: string): number {
  const tokens = value
    .split(/[,\t;\r\n]+/)
    .map((token) => token.trim())
    .filter(Boolean);
  if (tokens.length > 1 && /^(c[oó]digo(s)?|code(s)?)$/i.test(tokens[0])) return tokens.length - 1;
  return tokens.length;
}

/**
 * Importación real de unidades (AC-INV-3/4): elige la variante, pega o carga el
 * CSV, y muestra el resultado del servidor con rechazos por fila (sin el valor
 * importado). El contenido nunca se registra ni se loguea en el cliente.
 */
export function AdminImportModal({
  open,
  onClose,
  variants,
  onSubmit,
}: AdminImportModalProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [variantId, setVariantId] = useState("");
  const [text, setText] = useState("");
  const [filename, setFilename] = useState<string | undefined>(undefined);
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);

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
      if (e.key === "Escape" && !pending) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, pending]);

  if (!open) return null;

  const selected = variants.some((option) => option.variantId === variantId)
    ? variantId
    : (variants[0]?.variantId ?? "");
  const lines = countUnits(text);
  const canSubmit = !pending && selected !== "" && lines > 0;

  function handleFileChange(file: File | null) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setText(typeof reader.result === "string" ? reader.result : "");
      setFilename(file.name.slice(0, 200));
    };
    reader.readAsText(file);
  }

  async function handleSubmit() {
    if (!canSubmit) return;
    setPending(true);
    setOutcome(null);
    try {
      const result = await onSubmit({
        variantId: selected,
        text,
        ...(filename ? { filename } : {}),
      });
      setOutcome(result);
      if (result.ok) {
        setText("");
        setFilename(undefined);
      }
    } finally {
      setPending(false);
    }
  }

  const rejectionList = outcome?.ok ? outcome.data.errors.slice(0, MAX_LISTED_REJECTIONS) : [];
  const hiddenRejections =
    outcome?.ok && outcome.data.errors.length > MAX_LISTED_REJECTIONS
      ? outcome.data.errors.length - MAX_LISTED_REJECTIONS
      : 0;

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
        onClick={pending ? undefined : onClose}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        className="relative z-10 flex max-h-[min(40rem,calc(100dvh-2rem))] w-full max-w-lg flex-col gap-4 overflow-y-auto overscroll-contain rounded-xl border border-surface bg-surface p-5 shadow-elevate-lg outline-none motion-safe:animate-[pns-panel-in_200ms_cubic-bezier(0.23,1,0.32,1)]"
      >
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-base font-semibold text-text sm:text-lg">
              Importar unidades
            </h2>
            <p className="mt-1 text-sm text-muted">
              Cuentas: pares Correo,Contraseña (con encabezado Correo,Contraseña). Códigos/licencias: uno por línea o
              separados por coma; se descartan vacíos y duplicados. Cada valor válido es una unidad de stock.
            </p>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={onClose}
            disabled={pending}
            className={ADMIN_ICON_BTN_CLASS}
          >
            <AdminCloseIcon className="h-5 w-5" />
          </button>
        </div>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium uppercase tracking-wide text-muted">Variante</span>
          <select
            value={selected}
            onChange={(e) => setVariantId(e.target.value)}
            disabled={pending || variants.length === 0}
            className={ADMIN_INPUT_CLASS}
          >
            {variants.length === 0 ? (
              <option value="">Sin variantes de stock propio</option>
            ) : (
              variants.map((option) => (
                <option key={option.variantId} value={option.variantId}>
                  {option.label}
                </option>
              ))
            )}
          </select>
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium uppercase tracking-wide text-muted">
            Archivo CSV (opcional)
          </span>
          <input
            type="file"
            accept=".csv,text/csv,text/plain"
            disabled={pending}
            onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
            className="block w-full text-sm text-muted file:mr-3 file:min-h-11 file:rounded-lg file:border-0 file:bg-bg file:px-3 file:py-2.5 file:text-sm file:font-medium file:text-text"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium uppercase tracking-wide text-muted">Datos de las unidades</span>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={8}
            disabled={pending}
            placeholder="Pega aquí las filas con el formato indicado para esta variante."
            className={`${ADMIN_INPUT_CLASS} resize-y font-mono text-xs`}
          />
        </label>

        <div aria-live="polite" className="space-y-2 empty:hidden">
          {outcome && !outcome.ok ? (
            <ConfigAlert tone="error">
              No se pudo importar ({outcome.error.code} · ref. {outcome.error.correlationId}).
            </ConfigAlert>
          ) : null}
          {outcome?.ok ? (
            <div className="space-y-2">
              <p
                role="status"
                className={`rounded-xl border px-3 py-2.5 text-sm leading-relaxed ${
                  outcome.data.rejected > 0
                    ? "border-warning/40 bg-warning/10 text-warning"
                    : "border-success/40 bg-success/10 text-success"
                }`}
              >
                {outcome.data.valid} guardado{outcome.data.valid === 1 ? "" : "s"} de{" "}
                {outcome.data.total}; {outcome.data.rejected} rechazado
                {outcome.data.rejected === 1 ? "" : "s"}.
              </p>
              {rejectionList.length > 0 ? (
                <div className="rounded-lg border border-surface bg-bg p-3">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted">
                    Filas rechazadas
                  </p>
                  <ul className="mt-2 space-y-1 text-sm text-text">
                    {rejectionList.map((row) => (
                      <li key={`${row.row}-${row.reason}`} className="tabular-nums">
                        Fila {row.row}: {row.reason}
                        {row.detail ? ` (${row.detail})` : ""}
                      </li>
                    ))}
                  </ul>
                  {hiddenRejections > 0 ? (
                    <p className="mt-2 text-xs text-muted">y {hiddenRejections} más.</p>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} disabled={pending} className={ADMIN_SECONDARY_CTA_CLASS}>
            Cerrar
          </button>
          <button type="button" onClick={handleSubmit} className={ADMIN_CTA_CLASS} disabled={!canSubmit}>
            {pending ? "Importando…" : `Importar (${lines})`}
          </button>
        </div>
      </div>
    </div>
  );
}
