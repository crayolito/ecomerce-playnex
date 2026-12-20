import Link from "next/link";
import { buttonClassName } from "@/components/ui/button";

type CatalogPaginationProps = {
  basePath: string;
  page: number;
  totalPages: number;
  /** Término de búsqueda activo; se conserva en cada página. */
  q?: string | null;
};

const DISABLED_CLASS =
  "inline-flex min-h-11 cursor-not-allowed items-center justify-center rounded-md border border-white/10 bg-surface px-5 py-2.5 text-sm font-medium text-muted opacity-40";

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
          className={buttonClassName("outline")}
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
          className={buttonClassName("primary")}
        >
          Siguiente
        </Link>
      ) : (
        <span className={DISABLED_CLASS}>Siguiente</span>
      )}
    </nav>
  );
}
