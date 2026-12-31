import Link from "next/link";
import { notFound } from "next/navigation";
import type { CatalogCardProduct } from "../../../../data/shop-home.types";
import { Button } from "@/components/ui/button";
import { inputClassName } from "@/components/ui/field";
import { SearchIcon } from "@/components/ui/icons";
import { CATALOG_UNAVAILABLE, CATEGORY_NOT_FOUND } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { loadActiveCategories, loadCatalogPage, loadCategoryOrThrow } from "../data";
import type { CatalogCategory } from "../lib/catalog-queries";
import { CatalogErrorState } from "./catalog-error-state";
import { CatalogPagination } from "./catalog-pagination";
import { CategoryEmptyState } from "./category-empty-state";
import { CategoryProductGrid } from "./category-product-grid";

type CatalogListingProps = {
  /** `null` = catálogo completo. */
  categorySlug: string | null;
  page: number;
  /** Término de búsqueda saneado (`?q=`); `null` = lista sin filtro de texto. */
  q?: string | null;
};

type Loaded = {
  category: CatalogCategory | null;
  categories: CatalogCategory[];
  items: CatalogCardProduct[];
  page: number;
  totalPages: number;
  total: number;
};

const FOCUS_RING =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action";
const CHIP_BASE = `inline-flex min-h-11 items-center rounded-md border px-4 py-2 text-sm font-medium transition-[background-color,border-color,filter] duration-150 ease-out motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action`;
const CHIP_ACTIVE = "border-white/70 bg-surface text-text";
const CHIP_IDLE = "border-white/10 bg-transparent text-muted hover:border-white/25 hover:text-text";

async function load(categorySlug: string | null, page: number, q: string | null): Promise<Loaded> {
  const [categories, category] = await Promise.all([
    loadActiveCategories(),
    categorySlug ? loadCategoryOrThrow(categorySlug) : Promise.resolve(null),
  ]);
  const data = await loadCatalogPage({ page, categorySlug, q });
  return { category, categories, ...data };
}

/** Listado paginado por servidor. Lee searchParams/cookies: montar siempre bajo `<Suspense>`. */
export async function CatalogListing({ categorySlug, page, q = null }: CatalogListingProps) {
  let loaded: Loaded | null = null;
  let errorCode: string | null = null;
  try {
    loaded = await load(categorySlug, page, q);
  } catch (error) {
    if (!(error instanceof BusinessError)) throw error;
    errorCode = error.code;
  }

  if (errorCode === CATEGORY_NOT_FOUND) notFound();

  const title = loaded?.category?.name ?? "Catálogo";
  const basePath = loaded?.category ? `/categoria/${loaded.category.slug}` : "/catalogo";
  const isCategoryPage = Boolean(loaded?.category);

  return (
    <section
      aria-labelledby="catalog-heading"
      className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 sm:gap-8 sm:px-6 sm:py-10"
    >
      {isCategoryPage ? (
        <header
          data-testid="category-header-band"
          className="overflow-hidden rounded-lg bg-brand px-5 py-7 sm:px-8 sm:py-10"
        >
          <nav data-testid="category-breadcrumb" aria-label="Miga de pan" className="text-sm text-text/80">
            <ol className="flex flex-wrap items-center gap-2">
              <li>
                <Link
                  href="/"
                  className={`transition-[filter] duration-150 ease-out hover:brightness-125 motion-reduce:transition-none ${FOCUS_RING}`}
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
          <h1
            id="catalog-heading"
            className="mt-3 text-display font-bold leading-[1.05] tracking-tight text-text"
          >
            {title}
          </h1>
          {loaded?.category?.description ? (
            <p data-testid="category-description" className="mt-3 max-w-2xl text-sm text-text/90">
              {loaded.category.description}
            </p>
          ) : null}
          {q ? (
            <p data-testid="catalog-search-query" className="mt-3 text-sm text-text/90">
              Resultados para <span className="font-medium text-text">«{q}»</span>{" "}
              <Link
                href={basePath}
                className={`font-medium text-text underline underline-offset-4 hover:brightness-125 ${FOCUS_RING}`}
              >
                Limpiar búsqueda
              </Link>
            </p>
          ) : null}
          {loaded && loaded.total > 0 ? (
            <p
              data-testid="category-results-count"
              className="mt-2 text-sm tabular-nums text-text/80"
              aria-live="polite"
            >
              {loaded.total === 1 ? "1 producto" : `${loaded.total} productos`}
            </p>
          ) : null}
        </header>
      ) : (
        <header className="flex flex-col gap-4">
          <nav data-testid="category-breadcrumb" aria-label="Miga de pan" className="text-sm text-muted">
            <ol className="flex flex-wrap items-center gap-2">
              <li>
                <Link
                  href="/"
                  className={`transition-[filter] duration-150 ease-out hover:brightness-125 motion-reduce:transition-none ${FOCUS_RING}`}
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
          <div className="space-y-1">
            <h1 id="catalog-heading" className="text-h1 font-bold leading-tight tracking-tight text-text">
              {title}
            </h1>
            {loaded && loaded.total > 0 ? (
              <p
                data-testid="category-results-count"
                className="text-sm tabular-nums text-muted"
                aria-live="polite"
              >
                {loaded.total === 1 ? "1 producto" : `${loaded.total} productos`}
              </p>
            ) : null}
          </div>
          <form
            action="/catalogo"
            method="get"
            role="search"
            data-testid="catalog-search-form"
            className="flex w-full flex-col gap-2 sm:max-w-xl sm:flex-row"
          >
            <label htmlFor="catalog-q" className="sr-only">
              Buscar productos
            </label>
            <div className="relative min-w-0 flex-1">
              <span
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                aria-hidden="true"
              >
                <SearchIcon size={20} />
              </span>
              <input
                id="catalog-q"
                name="q"
                type="search"
                defaultValue={q ?? ""}
                placeholder="Busca un juego o una gift card"
                className={`${inputClassName} pl-10`}
              />
            </div>
            <Button type="submit" variant="outline" className="sm:w-auto">
              Buscar
            </Button>
          </form>
          {q ? (
            <p data-testid="catalog-search-query" className="text-sm text-muted">
              Resultados para <span className="font-medium text-text">«{q}»</span>{" "}
              <Link
                href={basePath}
                className={`font-medium text-action-text hover:underline ${FOCUS_RING}`}
              >
                Limpiar búsqueda
              </Link>
            </p>
          ) : null}
        </header>
      )}

      {loaded === null ? (
        <CatalogErrorState code={errorCode ?? CATALOG_UNAVAILABLE} />
      ) : (
        <>
          {loaded.categories.length > 0 ? (
            <nav aria-label="Categorías" data-testid="catalog-category-nav">
              <ul className="flex flex-wrap gap-2">
                <li>
                  <Link
                    href="/catalogo"
                    aria-current={loaded.category === null ? "page" : undefined}
                    className={`${CHIP_BASE} ${loaded.category === null ? CHIP_ACTIVE : CHIP_IDLE}`}
                  >
                    Todo
                  </Link>
                </li>
                {loaded.categories.map((entry) => {
                  const active = loaded.category?.id === entry.id;
                  return (
                    <li key={entry.id}>
                      <Link
                        href={`/categoria/${entry.slug}`}
                        aria-current={active ? "page" : undefined}
                        className={`${CHIP_BASE} ${active ? CHIP_ACTIVE : CHIP_IDLE}`}
                      >
                        {entry.name}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
          ) : null}

          {loaded.items.length === 0 ? (
            q ? (
              <section
                data-testid="catalog-search-empty"
                role="status"
                className="flex flex-col items-center justify-center rounded-lg border border-white/10 bg-surface px-6 py-16 text-center shadow-elevate-sm"
              >
                <p className="text-h3 font-semibold text-text">
                  No encontramos productos para «{q}»
                </p>
                <p className="mt-2 max-w-md text-sm text-muted">
                  Prueba con otro término o mira todo el catálogo.
                </p>
                <Button href="/catalogo" className="mt-6">
                  Ver todo el catálogo
                </Button>
              </section>
            ) : (
              <CategoryEmptyState reason="category" categoryLabel={title} />
            )
          ) : (
            <div className="flex flex-col gap-6">
              <CategoryProductGrid products={loaded.items} />
              <CatalogPagination
                basePath={basePath}
                page={loaded.page}
                totalPages={loaded.totalPages}
                q={q}
              />
            </div>
          )}
        </>
      )}
    </section>
  );
}
