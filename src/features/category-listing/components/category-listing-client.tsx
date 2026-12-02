"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import type {
  HeaderCategory,
  Product,
  ProductPlatform,
} from "../../../../data/shop-home.types";
import {
  filterAndSortProducts,
  type ProductListFilters,
  type SortKey,
} from "../lib/filter-sort-products";
import { CategoryEmptyState } from "./category-empty-state";
import { CategoryFilters } from "./category-filters";
import { CategoryProductGrid } from "./category-product-grid";
import { FiltersBottomSheet } from "./filters-bottom-sheet";

type CategoryListingClientProps = {
  categories: HeaderCategory[];
  products: Product[];
  initialCategoryId: string | null;
};

const PAGE_SIZE = 12;

const DEFAULT_FILTERS: ProductListFilters = {
  categoryIds: [],
  priceMinCents: null,
  priceMaxCents: null,
  platforms: [],
  sort: "relevancia",
};

function isFiltersActive(filters: ProductListFilters): boolean {
  return (
    filters.categoryIds.length > 0 ||
    filters.priceMinCents !== null ||
    filters.priceMaxCents !== null ||
    filters.platforms.length > 0 ||
    filters.sort !== DEFAULT_FILTERS.sort
  );
}

export function CategoryListingClient({
  categories,
  products,
  initialCategoryId,
}: CategoryListingClientProps) {
  const headingId = useId();
  const [filters, setFilters] = useState<ProductListFilters>(DEFAULT_FILTERS);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [filtersForPage, setFiltersForPage] = useState(filters);
  const [sheetOpen, setSheetOpen] = useState(false);

  // Reset pagination when filters change (adjust state during render).
  if (filters !== filtersForPage) {
    setFiltersForPage(filters);
    setVisibleCount(PAGE_SIZE);
  }

  const lockedCategory =
    initialCategoryId === null
      ? null
      : (categories.find((category) => category.id === initialCategoryId) ??
        null);

  const title = lockedCategory?.label ?? "Catálogo";
  const showCategoryChecklist = initialCategoryId === null;
  const hasCategoryProducts = products.length > 0;
  const hasActiveFilters = isFiltersActive(filters);

  const filteredProducts = useMemo(
    () => filterAndSortProducts(products, filters, categories),
    [products, filters, categories],
  );

  const visibleProducts = filteredProducts.slice(0, visibleCount);
  const canLoadMore = visibleCount < filteredProducts.length;
  const resultCountLabel =
    filteredProducts.length === 1
      ? "1 producto"
      : `${filteredProducts.length} productos`;

  function handleReset() {
    setFilters(DEFAULT_FILTERS);
    setVisibleCount(PAGE_SIZE);
  }

  function renderFilterPanel() {
    return (
      <CategoryFilters
        filters={filters}
        categories={categories}
        showCategoryChecklist={showCategoryChecklist}
        hasActiveFilters={hasActiveFilters}
        onCategoryIdsChange={(categoryIds) =>
          setFilters((current) => ({ ...current, categoryIds }))
        }
        onPriceMinChange={(priceMinCents) =>
          setFilters((current) => ({ ...current, priceMinCents }))
        }
        onPriceMaxChange={(priceMaxCents) =>
          setFilters((current) => ({ ...current, priceMaxCents }))
        }
        onPlatformsChange={(platforms: ProductPlatform[]) =>
          setFilters((current) => ({ ...current, platforms }))
        }
        onSortChange={(sort: SortKey) =>
          setFilters((current) => ({ ...current, sort }))
        }
        onReset={handleReset}
      />
    );
  }

  return (
    <section
      aria-labelledby={headingId}
      className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8 sm:gap-8 sm:px-6 sm:py-10"
    >
      <nav
        data-testid="category-breadcrumb"
        aria-label="Miga de pan"
        className="text-sm text-muted"
      >
        <ol className="flex flex-wrap items-center gap-2">
          <li>
            <Link
              href="/"
              className="transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              Inicio
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li className="font-medium text-text" aria-current="page">
            {title}
          </li>
        </ol>
      </nav>

      <header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-2">
          <h1
            id={headingId}
            className="text-3xl font-semibold text-text sm:text-4xl"
          >
            {title}
          </h1>
          {lockedCategory?.description ? (
            <p className="max-w-2xl text-sm text-muted">
              {lockedCategory.description}
            </p>
          ) : null}
          {lockedCategory ? (
            <div className="mt-1 flex flex-wrap items-center gap-3">
              <span
                data-testid="category-locked-chip"
                className="inline-flex items-center rounded-md bg-brand px-2.5 py-1 text-xs font-medium text-text"
              >
                {lockedCategory.label}
              </span>
              <Link
                href="/catalogo"
                data-testid="category-see-all-catalog"
                className="inline-flex min-h-11 items-center text-sm font-medium text-action transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
              >
                Ver todo el catálogo
              </Link>
            </div>
          ) : null}
        </div>
        {hasCategoryProducts ? (
          <p
            data-testid="category-results-count"
            className="text-sm tabular-nums text-muted"
            aria-live="polite"
          >
            {resultCountLabel}
          </p>
        ) : null}
      </header>

      {!hasCategoryProducts ? (
        <CategoryEmptyState reason="category" categoryLabel={title} />
      ) : (
        <>
          <div className="flex items-center justify-between gap-3 lg:hidden">
            <button
              type="button"
              data-testid="category-filters-open"
              aria-haspopup="dialog"
              aria-expanded={sheetOpen}
              onClick={() => setSheetOpen(true)}
              className="elevate-interactive inline-flex min-h-11 items-center justify-center rounded-lg border border-surface bg-surface px-4 py-2 text-sm font-medium text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              Filtros
            </button>
          </div>

          {/* Sin items-start: la columna del sidebar debe estirarse para que sticky tenga recorrido. */}
          <div className="flex flex-col gap-6 lg:flex-row lg:gap-8">
            {/* Sin w-full aquí: en flex-row se comía el grid (lg:w-1/4 no se generaba). */}
            <div className="hidden shrink-0 lg:block lg:basis-1/4 lg:max-w-xs">
              {renderFilterPanel()}
            </div>

            <div className="min-w-0 flex-1">
              {filteredProducts.length === 0 ? (
                <CategoryEmptyState
                  reason="filters"
                  categoryLabel={title}
                  onClearFilters={handleReset}
                />
              ) : (
                <div className="flex flex-col gap-6">
                  <CategoryProductGrid products={visibleProducts} />
                  {canLoadMore ? (
                    <div className="flex justify-center">
                      <button
                        type="button"
                        data-testid="category-load-more"
                        onClick={() =>
                          setVisibleCount((current) => current + PAGE_SIZE)
                        }
                        className="elevate-interactive inline-flex min-h-11 items-center justify-center rounded-lg bg-action px-5 py-2.5 text-sm font-medium text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                      >
                        Cargar más
                      </button>
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          </div>

          <FiltersBottomSheet
            open={sheetOpen}
            onClose={() => setSheetOpen(false)}
          >
            {renderFilterPanel()}
          </FiltersBottomSheet>
        </>
      )}
    </section>
  );
}
