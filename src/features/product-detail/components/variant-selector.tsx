"use client";

import { useMemo, useRef, useState } from "react";
import type { Variant } from "../../../../data/product-detail.types";
import { VariantBottomSheet } from "./variant-bottom-sheet";
import { VariantCard } from "./variant-card";

type VariantSelectorProps = {
  variants: Variant[];
  selectedVariantId: string | null;
  onSelect: (variantId: string) => void;
};

/** Más de 4 paquetes ya justifica el bottom sheet en móvil. */
export const VARIANT_BOTTOM_SHEET_THRESHOLD = 4;

function hasLongVariantNames(variants: Variant[]): boolean {
  return variants.some((variant) => variant.name.length > 18);
}

function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

/**
 * "Elige tu paquete" (sin "1."): desktop en grilla de 2 columnas. En móvil,
 * con muchos paquetes el botón abre el bottom sheet con lista desplazable y
 * búsqueda; con pocos mantiene la grilla (2 columnas, 1 si son nombres largos).
 */
export function VariantSelector({
  variants,
  selectedVariantId,
  onSelect,
}: VariantSelectorProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const triggerRef = useRef<HTMLButtonElement>(null);

  const selectedVariant =
    variants.find((variant) => variant.id === selectedVariantId) ?? null;
  const manyVariants = variants.length > VARIANT_BOTTOM_SHEET_THRESHOLD;

  const filteredVariants = useMemo(() => {
    const query = normalizeSearch(searchTerm);
    if (query === "") return variants;
    return variants.filter((variant) =>
      normalizeSearch(variant.name).includes(query),
    );
  }, [searchTerm, variants]);

  if (variants.length === 0) return null;
  const single = variants.length === 1;
  const stacked = hasLongVariantNames(variants);

  function closeSheet() {
    setSheetOpen(false);
    setSearchTerm("");
    triggerRef.current?.focus();
  }

  function handleSelect(variantId: string) {
    onSelect(variantId);
    if (manyVariants) closeSheet();
  }

  return (
    <section aria-labelledby="variant-step-heading" className="flex flex-col gap-3">
      <h2 id="variant-step-heading" className="text-h3 font-semibold text-text">
        Elige tu paquete
      </h2>

      {manyVariants ? (
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          aria-controls="variant-bottom-sheet-dialog"
          data-testid="variant-sheet-trigger"
          onClick={() => setSheetOpen(true)}
          className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border border-white/15 bg-surface px-4 py-3 text-left transition-[border-color,filter] duration-150 ease-out hover:border-white/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action lg:hidden"
        >
          <span className="min-w-0">
            <span className="block text-xs font-medium text-muted">
              Paquete seleccionado
            </span>
            <span className="block truncate text-base font-semibold text-text">
              {selectedVariant?.name ?? "Elegir paquete"}
            </span>
          </span>
          <span className="shrink-0 text-sm font-medium text-action-text">
            Cambiar
          </span>
        </button>
      ) : null}

      <div
        data-testid="variant-grid"
        className={[
          "grid gap-3",
          manyVariants ? "hidden lg:grid" : "",
          single || stacked ? "grid-cols-1" : "grid-cols-2",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {variants.map((variant) => (
          <VariantCard
            key={variant.id}
            variant={variant}
            selected={selectedVariantId === variant.id}
            onSelect={handleSelect}
          />
        ))}
      </div>

      {manyVariants ? (
        <VariantBottomSheet
          open={sheetOpen}
          variants={variants}
          filteredVariants={filteredVariants}
          selectedVariantId={selectedVariantId}
          searchTerm={searchTerm}
          onSearchTermChange={setSearchTerm}
          onSelect={handleSelect}
          onClose={closeSheet}
        />
      ) : null}
    </section>
  );
}
