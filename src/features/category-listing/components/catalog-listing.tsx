import Link from "next/link";
import { notFound } from "next/navigation";
import type { CatalogCardProduct } from "../../../../data/shop-home.types";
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
const CHIP_CLASS = `elevate-interactive inline-flex min-h-11 items-center rounded-lg border bg-surface px-4 py-2 text-sm font-medium text-text hover:brightness-125 active:brightness-90 ${FOCUS_RING}`;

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

  return (
    <section
      aria-labelledby="catalog-heading"
      className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8 sm:gap-8 sm:px-6 sm:py-10"
    >
      <nav data-testid="category-breadcrumb" aria-label="Miga de pan" className="text-sm text-muted">
        <ol className="flex flex-wrap items-center gap-2">
          <li>
            <Link
              href="/"
              className={`transition-[filter] duration-150 ease-out hover:brightness-125 ${FOCUS_RING}`}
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
        <div className="space-y-1">
          <h1 id="catalog-heading" className="text-3xl font-semibold text-text sm:text-4xl">
            {title}
          </h1>
          {q ? (
            <p data-testid="catalog-search-query" className="text-sm text-muted">
              Resultados para <span className="font-medium text-text">«{q}»</span> ·{" "}
              <Link href={basePath} className={`font-medium text-action-text hover:underline ${FOCUS_RING}`}>
                Limpiar búsqueda
              </Link>
            </p>
          ) : null}
        </div>
        {loaded && loaded.total > 0 ? (
          <p
            data-testid="category-results-count"
            className="text-sm tabular-nums text-muted"
            aria-live="polite"
          >
            {loaded.total === 1 ? "1 producto" : `${loaded.total} productos`}
          </p>
        ) : null}
      </header>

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
                    className={`${CHIP_CLASS} ${loaded.category === null ? "border-action" : "border-surface"}`}
                  >
                    Todo
                  </Link>
                </li>
                {loaded.categories.map((entry) => (
                  <li key={entry.id}>
                    <Link
                      href={`/categoria/${entry.slug}`}
                      aria-current={loaded.category?.id === entry.id ? "page" : undefined}
                      className={`${CHIP_CLASS} ${loaded.category?.id === entry.id ? "border-action" : "border-surface"}`}
                    >
                      {entry.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}

          {loaded.items.length === 0 ? (
            q ? (
              <section
                data-testid="catalog-search-empty"
                role="status"
                className="flex flex-col items-center justify-center rounded-xl bg-surface px-6 py-16 text-center shadow-elevate-sm"
              >
                <p className="text-base font-semibold text-text">
                  No encontramos productos para «{q}»
                </p>
                <p className="mt-2 max-w-md text-sm text-muted">
                  Prueba con otro término o mira todo el catálogo.
                </p>
                <Link
                  href="/catalogo"
                  className="elevate-interactive mt-6 inline-flex min-h-11 items-center justify-center rounded-lg bg-action px-4 py-2 text-sm font-medium text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                >
                  Ver todo el catálogo
                </Link>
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
