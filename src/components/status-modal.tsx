"use client";

import { useEffect, useId, useRef } from "react";

export type StatusModalStatus = "warning" | "error";

export type StatusModalProps = {
  open: boolean;
  status: StatusModalStatus;
  title: string;
  description: string;
  primaryLabel: string;
  secondaryLabel?: string;
  onPrimary: () => void;
  onSecondary: () => void;
  /** Si true (default), el click en el overlay no cierra. */
  blocking?: boolean;
};

const strokeProps = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

function StatusIcon({ status }: { status: StatusModalStatus }) {
  const common = {
    className: "h-10 w-10 shrink-0 text-action",
    viewBox: "0 0 24 24",
    width: 40,
    height: 40,
    "aria-hidden": true as const,
  };

  if (status === "warning") {
    return (
      <svg {...common} {...strokeProps}>
        <path d="M12 3.5L21 19H3L12 3.5z" />
        <path d="M12 10v4" />
        <path d="M12 16.5h.01" />
      </svg>
    );
  }

  return (
    <svg {...common} {...strokeProps}>
      <circle cx="12" cy="12" r="9" />
      <path d="M15 9l-6 6" />
      <path d="M9 9l6 6" />
    </svg>
  );
}

/**
 * Modal de estado bloqueante (warning|error). Presentación pura — sin fetch.
 * Modo conformidad: tokens brand/bg/surface/text/muted/action; SVG stroke como shop-home.
 */
export function StatusModal({
  open,
  status,
  title,
  description,
  primaryLabel,
  secondaryLabel = "Cancelar",
  onPrimary,
  onSecondary,
  blocking = true,
}: StatusModalProps) {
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
        onSecondary();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onSecondary]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex min-h-dvh items-center justify-center bg-bg/80 p-4 sm:p-6"
      data-testid="status-modal"
      data-status={status}
      onClick={() => {
        if (!blocking) onSecondary();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        className="mx-auto w-full max-w-lg rounded-2xl border border-surface bg-surface p-5 sm:p-6 outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex flex-col gap-4">
          <StatusIcon status={status} />

          <div className="flex flex-col gap-2">
            <h2 id={titleId} className="text-lg font-semibold text-text">
              {title}
            </h2>
            <p id={descriptionId} className="text-sm leading-relaxed text-muted">
              {description}
            </p>
          </div>

          <div className="mt-1 flex flex-col gap-2 sm:flex-row-reverse sm:justify-start">
            <button
              type="button"
              onClick={onPrimary}
              className="min-h-11 rounded-lg bg-action px-4 py-2.5 text-sm font-medium text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              {primaryLabel}
            </button>
            <button
              type="button"
              onClick={onSecondary}
              className="min-h-11 rounded-lg px-4 py-2.5 text-sm font-medium text-muted transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              {secondaryLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
