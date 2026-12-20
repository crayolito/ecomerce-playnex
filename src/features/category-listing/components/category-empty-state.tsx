import { Button } from "@/components/ui/button";

type CategoryEmptyStateProps = {
  /** Vacío de categoría (sin productos en fixture) vs vacío por filtros. */
  reason: "category" | "filters";
  categoryLabel: string;
  onClearFilters?: () => void;
};

export function CategoryEmptyState({
  reason,
  categoryLabel,
  onClearFilters,
}: CategoryEmptyStateProps) {
  const isCategoryEmpty = reason === "category";

  return (
    <div
      data-testid="category-empty-state"
      role="status"
      className="flex flex-col items-center justify-center rounded-lg border border-white/10 bg-surface px-6 py-16 text-center shadow-elevate-sm"
    >
      <p className="text-h3 font-semibold text-text">
        {isCategoryEmpty
          ? `Todavía no hay productos en ${categoryLabel}`
          : "No encontramos productos con esos filtros"}
      </p>
      <p className="mt-2 max-w-md text-sm text-muted">
        {isCategoryEmpty
          ? "Vuelve más tarde o explora otra categoría desde el menú."
          : "Ajusta el rango de precio, la plataforma o restablece los filtros."}
      </p>
      {isCategoryEmpty ? (
        <Button href="/catalogo" className="mt-6">
          Ver todo el catálogo
        </Button>
      ) : onClearFilters ? (
        <Button type="button" data-testid="category-empty-clear-filters" onClick={onClearFilters} className="mt-6">
          Limpiar filtros
        </Button>
      ) : null}
    </div>
  );
}
