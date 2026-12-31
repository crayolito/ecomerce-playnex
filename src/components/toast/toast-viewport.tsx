"use client";

import { useEffect, useState } from "react";
import {
  AUTO_DISMISS_MS,
  useToast,
  useToastItems,
  type ToastItem,
  type ToastVariant,
} from "./toast-context";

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

function ToastViewportItem({
  item,
  onDismiss,
  onPause,
  onResume,
}: {
  item: ToastItem;
  onDismiss: (id: string) => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;

  useEffect(() => {
    if (paused) onPause(item.id);
    else onResume(item.id);
  }, [item.id, onPause, onResume, paused]);

  useEffect(() => {
    return () => {
      onResume(item.id);
    };
  }, [item.id, onResume]);

  return (
    <div
      role="status"
      data-testid={`toast-${item.variant}`}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) {
          setFocused(false);
        }
      }}
      className={[
        "pointer-events-auto relative flex items-center gap-2.5 rounded-xl border bg-surface",
        "px-3 py-3 pb-3.5 shadow-elevate-md",
        "motion-safe:animate-[pns-panel-in_200ms_cubic-bezier(0.23,1,0.32,1)]",
        variantClasses(item.variant),
      ].join(" ")}
    >
      <span className="flex h-5 shrink-0 items-center justify-center">
        <VariantIcon variant={item.variant} />
      </span>
      <p className="min-w-0 flex-1 text-left text-sm leading-snug text-text">
        {item.message}
      </p>
      <button
        type="button"
        aria-label="Cerrar aviso"
        onClick={() => onDismiss(item.id)}
        className="inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded-lg text-muted transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
      >
        <CloseGlyph />
      </button>
      <div
        aria-hidden="true"
        data-testid="toast-progress"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 overflow-hidden rounded-b-xl bg-bg"
      >
        <div
          data-testid="toast-progress-bar"
          className="h-full w-full origin-left bg-action motion-safe:animate-[pns-toast-progress_3000ms_linear_forwards] motion-reduce:hidden"
          style={{
            animationDuration: `${AUTO_DISMISS_MS}ms`,
            animationPlayState: paused ? "paused" : "running",
          }}
        />
      </div>
    </div>
  );
}

/**
 * Contenedor fijo de toasts — esquina superior derecha, debajo del header.
 */
export function ToastViewport() {
  const toasts = useToastItems();
  const { dismiss, pause, resume } = useToast();

  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed right-4 top-20 z-[60] flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2"
      data-testid="toast-viewport"
      aria-live="polite"
      aria-relevant="additions"
    >
      {toasts.map((item) => (
        <ToastViewportItem
          key={item.id}
          item={item}
          onDismiss={dismiss}
          onPause={pause}
          onResume={resume}
        />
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
