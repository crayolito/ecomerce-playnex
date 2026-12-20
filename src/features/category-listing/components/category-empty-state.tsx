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
      className="flex flex-col items-center justify-center rounded-xl bg-surface px-6 py-16 text-center shadow-elevate-sm"
    >
      <p className="text-base font-semibold text-text">
        {isCategoryEmpty
          ? `Todavía no hay productos en ${categoryLabel}`
          : "No encontramos productos con esos filtros"}
      </p>
      <p className="mt-2 max-w-md text-sm text-muted">
        {isCategoryEmpty
          ? "Vuelve más tarde o explora otra categoría desde el menú."
          : "Ajusta el rango de precio, la plataforma o restablece los filtros."}
      </p>
      {!isCategoryEmpty && onClearFilters ? (
        <button
          type="button"
          data-testid="category-empty-clear-filters"
          onClick={onClearFilters}
          className="elevate-interactive mt-6 inline-flex min-h-11 items-center justify-center rounded-lg bg-action px-4 py-2 text-sm font-medium text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          Limpiar filtros
        </button>
      ) : null}
    </div>
  );
}
