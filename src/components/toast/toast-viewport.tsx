"use client";

import { useToast, useToastItems, type ToastVariant } from "./toast-context";

function variantClasses(variant: ToastVariant): string {
  switch (variant) {
    case "success":
      return "border-action text-text";
    case "error":
      return "border-action text-text";
    case "info":
    default:
      return "border-surface text-text";
  }
}

function VariantIcon({ variant }: { variant: ToastVariant }) {
  const common = {
    className: "h-4 w-4 shrink-0 text-action-text",
    viewBox: "0 0 24 24",
    width: 16,
    height: 16,
    fill: "none" as const,
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
  };

  if (variant === "success") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="9" />
        <path d="M8.5 12.5l2.5 2.5 4.5-5" />
      </svg>
    );
  }

  if (variant === "error") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="9" />
        <path d="M15 9l-6 6" />
        <path d="M9 9l6 6" />
      </svg>
    );
  }

  return (
    <svg {...common}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v5" />
      <path d="M12 16h.01" />
    </svg>
  );
}

/**
 * Contenedor fijo de toasts — esquina superior derecha, debajo del header.
 */
export function ToastViewport() {
  const toasts = useToastItems();
  const { dismiss } = useToast();

  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed right-4 top-20 z-[60] flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2"
      data-testid="toast-viewport"
      aria-live="polite"
      aria-relevant="additions"
    >
      {toasts.map((item) => (
        <div
          key={item.id}
          role="status"
          data-testid={`toast-${item.variant}`}
          className={[
            "pointer-events-auto flex items-start gap-3 rounded-xl border bg-surface px-3 py-3 shadow-elevate-md",
            "motion-safe:animate-[pns-panel-in_200ms_cubic-bezier(0.23,1,0.32,1)]",
            variantClasses(item.variant),
          ].join(" ")}
        >
          <VariantIcon variant={item.variant} />
          <p className="min-w-0 flex-1 text-sm leading-snug text-text">
            {item.message}
          </p>
          <button
            type="button"
            aria-label="Cerrar aviso"
            onClick={() => dismiss(item.id)}
            className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg text-muted transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            <CloseGlyph />
          </button>
        </div>
      ))}
    </div>
  );
}

function CloseGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 6l12 12" />
      <path d="M18 6L6 18" />
    </svg>
  );
}
