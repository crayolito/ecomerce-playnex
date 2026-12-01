"use client";

import type { HeaderCategory, ProductPlatform } from "../../../../data/shop-home.types";
import type {
  ProductListFilters,
  SortKey,
} from "../lib/filter-sort-products";

type CategoryFiltersProps = {
  filters: ProductListFilters;
  categories: HeaderCategory[];
  showCategoryChecklist: boolean;
  hasActiveFilters: boolean;
  onCategoryIdsChange: (categoryIds: string[]) => void;
  onPriceMinChange: (value: number | null) => void;
  onPriceMaxChange: (value: number | null) => void;
  onPlatformsChange: (platforms: ProductPlatform[]) => void;
  onSortChange: (sort: SortKey) => void;
  onReset: () => void;
};

const PLATFORM_OPTIONS: { value: ProductPlatform; label: string }[] = [
  { value: "digital", label: "Digital" },
  { value: "mobile", label: "Mobile" },
  { value: "pc", label: "PC" },
  { value: "console", label: "Console" },
  { value: "streaming", label: "Streaming" },
];

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "relevancia", label: "Relevancia" },
  { value: "precio-asc", label: "Precio asc" },
  { value: "precio-desc", label: "Precio desc" },
  { value: "mas-vendidos", label: "Más vendidos" },
];

/** CONTROL_CLASS citado del panel previo: min-h-11, border-surface, bg-bg, caret-action. */
const CONTROL_CLASS =
  "min-h-11 w-full rounded-lg border border-surface bg-bg px-3 py-2 text-sm text-text caret-action transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action";

const CHECK_ROW_CLASS =
  "flex min-h-11 items-center gap-3 rounded-lg px-2 text-sm text-text transition-[filter] duration-150 ease-out hover:brightness-125";

/** Input en dólares → centavos enteros (sin float como fuente de verdad). */
function parseOptionalDollarsToCents(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const match = /^(\d+)(?:\.(\d{0,2}))?$/.exec(trimmed);
  if (!match) return null;
  const whole = Number.parseInt(match[1] ?? "0", 10);
  const fractionRaw = match[2] ?? "";
  const fraction = Number.parseInt(fractionRaw.padEnd(2, "0").slice(0, 2) || "0", 10);
  if (!Number.isInteger(whole) || !Number.isInteger(fraction) || whole < 0) {
    return null;
  }
  return whole * 100 + fraction;
}

function formatCentsAsDollars(cents: number | null): string {
  if (cents === null) return "";
  const whole = Math.trunc(cents / 100);
  const fraction = Math.abs(cents % 100);
  if (fraction === 0) return String(whole);
  const fractionPad = fraction < 10 ? `0${fraction}` : String(fraction);
  return `${whole}.${fractionPad}`;
}

function toggleInList<T extends string>(list: T[], value: T): T[] {
  return list.includes(value)
    ? list.filter((item) => item !== value)
    : [...list, value];
}

export function CategoryFilters({
  filters,
  categories,
  showCategoryChecklist,
  hasActiveFilters,
  onCategoryIdsChange,
  onPriceMinChange,
  onPriceMaxChange,
  onPlatformsChange,
  onSortChange,
  onReset,
}: CategoryFiltersProps) {
  return (
    <aside
      data-testid="category-filters"
      aria-label="Filtros del catálogo"
      className="flex flex-col gap-5 rounded-xl bg-surface p-4 shadow-elevate-sm lg:sticky lg:top-24 lg:self-start"
    >
      <p className="text-sm font-semibold text-text">Filtros</p>

      {showCategoryChecklist ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-xs font-medium text-muted">Categoría</legend>
          <div
            role="group"
            aria-label="Filtrar por categoría"
            className="flex flex-col gap-1"
            data-testid="category-filter-categories"
          >
            {categories.map((category) => {
              const checked = filters.categoryIds.includes(category.id);
              return (
                <label key={category.id} className={CHECK_ROW_CLASS}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      onCategoryIdsChange(
                        toggleInList(filters.categoryIds, category.id),
                      )
                    }
                    className="h-4 w-4 accent-action"
                    data-testid={`category-filter-category-${category.id}`}
                  />
                  <span>{category.label}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ) : null}

      <fieldset className="flex flex-col gap-2">
        <legend className="text-xs font-medium text-muted">Precio (USD)</legend>
        <div className="grid grid-cols-2 gap-2" data-testid="category-filter-price">
          <div className="flex flex-col gap-1">
            <label htmlFor="category-price-min" className="text-xs text-muted">
              Mín
            </label>
            <input
              id="category-price-min"
              data-testid="category-filter-price-min"
              type="number"
              inputMode="decimal"
              min={0}
              step={0.01}
              value={formatCentsAsDollars(filters.priceMinCents)}
              onChange={(event) =>
                onPriceMinChange(parseOptionalDollarsToCents(event.target.value))
              }
              className={CONTROL_CLASS}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="category-price-max" className="text-xs text-muted">
              Máx
            </label>
            <input
              id="category-price-max"
              data-testid="category-filter-price-max"
              type="number"
              inputMode="decimal"
              min={0}
              step={0.01}
              value={formatCentsAsDollars(filters.priceMaxCents)}
              onChange={(event) =>
                onPriceMaxChange(parseOptionalDollarsToCents(event.target.value))
              }
              className={CONTROL_CLASS}
            />
          </div>
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-xs font-medium text-muted">Plataforma</legend>
        <div
          role="group"
          aria-label="Filtrar por plataforma"
          className="flex flex-col gap-1"
          data-testid="category-filter-platforms"
        >
          {PLATFORM_OPTIONS.map((option) => {
            const checked = filters.platforms.includes(option.value);
            return (
              <label key={option.value} className={CHECK_ROW_CLASS}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() =>
                    onPlatformsChange(
                      toggleInList(filters.platforms, option.value),
                    )
                  }
                  className="h-4 w-4 accent-action"
                  data-testid={`category-filter-platform-${option.value}`}
                />
                <span>{option.label}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="flex flex-col gap-2">
        <label htmlFor="category-sort" className="text-xs font-medium text-muted">
          Ordenar por
        </label>
        <select
          id="category-sort"
          data-testid="category-filter-sort"
          value={filters.sort}
          onChange={(event) => {
            const next = SORT_OPTIONS.find(
              (option) => option.value === event.target.value,
            );
            if (next) onSortChange(next.value);
          }}
          className={CONTROL_CLASS}
        >
          {SORT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      {hasActiveFilters ? (
        <button
          type="button"
          data-testid="category-filters-reset"
          onClick={onReset}
          className="elevate-interactive min-h-11 rounded-lg border border-surface bg-bg px-3 py-2 text-sm font-medium text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          Limpiar filtros
        </button>
      ) : null}
    </aside>
  );
}
