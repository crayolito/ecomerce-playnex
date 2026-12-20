"use client";

import { useEffect, useRef } from "react";
import type { Variant } from "../../../../data/product-detail.types";
import { VariantCard } from "./variant-card";

type VariantBottomSheetProps = {
  open: boolean;
  variants: Variant[];
  filteredVariants: Variant[];
  selectedVariantId: string | null;
  searchTerm: string;
  onSearchTermChange: (value: string) => void;
  onSelect: (variantId: string) => void;
  onClose: () => void;
};

const SHEET_FOCUSABLE_SELECTOR =
  'a[href],button:not([disabled]),select:not([disabled]),input:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * Hoja inferior móvil para elegir entre muchos paquetes: lista desplazable,
 * búsqueda, cierre con botón/Escape y foco atrapado dentro del diálogo.
 */
export function VariantBottomSheet({
  open,
  variants,
  filteredVariants,
  selectedVariantId,
  searchTerm,
  onSearchTermChange,
  onSelect,
  onClose,
}: VariantBottomSheetProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    searchInputRef.current?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      const focusable = dialog
        ? Array.from(
            dialog.querySelectorAll<HTMLElement>(SHEET_FOCUSABLE_SELECTOR),
          )
        : [];
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !dialog?.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      data-testid="variant-bottom-sheet"
      className="fixed inset-0 z-50 lg:hidden"
    >
      <button
        type="button"
        aria-label="Cerrar selector de paquetes"
        className="absolute inset-0 bg-bg/80"
        onClick={onClose}
      />
      <div
        ref={dialogRef}
        id="variant-bottom-sheet-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="variant-sheet-title"
        className="absolute inset-x-0 bottom-0 flex max-h-[85dvh] flex-col rounded-t-2xl border-t border-white/10 bg-bg shadow-elevate-lg"
        style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
      >
        <div className="flex items-start justify-between gap-3 border-b border-white/10 px-4 pb-3 pt-4">
          <div className="min-w-0">
            <h2
              id="variant-sheet-title"
              className="text-h3 font-semibold text-text"
            >
              Elige tu paquete
            </h2>
            <p className="mt-0.5 text-sm text-muted">
              {variants.length} opciones disponibles
            </p>
          </div>
          <button
            type="button"
            aria-label="Cerrar selector de paquetes"
            data-testid="variant-bottom-sheet-close"
            onClick={onClose}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-muted transition-[color,background-color] duration-150 ease-out hover:bg-surface hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="border-b border-white/10 px-4 py-3">
          <label htmlFor="variant-sheet-search" className="sr-only">
            Buscar paquete
          </label>
          <input
            ref={searchInputRef}
            id="variant-sheet-search"
            type="search"
            inputMode="search"
            autoComplete="off"
            value={searchTerm}
            onChange={(event) => onSearchTermChange(event.target.value)}
            placeholder="Buscar paquete"
            data-testid="variant-bottom-sheet-search"
            className="min-h-11 w-full rounded-lg border border-surface bg-surface px-3 py-2.5 text-base text-text placeholder:text-muted caret-action focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action sm:text-sm"
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
          {filteredVariants.length > 0 ? (
            <ul data-testid="variant-sheet-list" className="grid grid-cols-1 gap-3">
              {filteredVariants.map((variant) => (
                <li key={variant.id}>
                  <VariantCard
                    variant={variant}
                    selected={selectedVariantId === variant.id}
                    onSelect={onSelect}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p
              role="status"
              data-testid="variant-bottom-sheet-empty"
              className="py-6 text-center text-sm text-muted"
            >
              No encontramos paquetes con ese nombre.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function CloseIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M6 6l12 12M18 6L6 18"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}
