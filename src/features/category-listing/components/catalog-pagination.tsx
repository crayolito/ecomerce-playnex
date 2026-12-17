import Link from "next/link";

type CatalogPaginationProps = {
  basePath: string;
  page: number;
  totalPages: number;
  /** Término de búsqueda activo; se conserva en cada página. */
  q?: string | null;
};

const LINK_CLASS =
  "elevate-interactive inline-flex min-h-11 items-center justify-center rounded-lg px-5 py-2.5 text-sm font-medium text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action";
const DISABLED_CLASS =
  "inline-flex min-h-11 cursor-not-allowed items-center justify-center rounded-lg bg-surface px-5 py-2.5 text-sm font-medium text-muted opacity-40";

function pageHref(basePath: string, page: number, q?: string | null): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `${basePath}?${query}` : basePath;
}

/** Paginación por servidor: cada página es una URL (`?page=N`), sin estado en el cliente. */
export function CatalogPagination({ basePath, page, totalPages, q = null }: CatalogPaginationProps) {
  if (totalPages <= 1) return null;

  return (
    <nav
      aria-label="Paginación"
      data-testid="catalog-pagination"
      className="flex items-center justify-center gap-3"
    >
      {page > 1 ? (
        <Link
          href={pageHref(basePath, page - 1, q)}
          rel="prev"
          data-testid="catalog-page-prev"
          className={`${LINK_CLASS} bg-surface`}
        >
          Anterior
        </Link>
      ) : (
        <span className={DISABLED_CLASS}>Anterior</span>
      )}

      <p className="text-sm tabular-nums text-muted" aria-current="page">
        Página {page} de {totalPages}
      </p>

      {page < totalPages ? (
        <Link
          href={pageHref(basePath, page + 1, q)}
          rel="next"
          data-testid="catalog-page-next"
          className={`${LINK_CLASS} bg-action`}
        >
          Siguiente
        </Link>
      ) : (
        <span className={DISABLED_CLASS}>Siguiente</span>
      )}
    </nav>
  );
}
