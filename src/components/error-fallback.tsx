"use client";

import { referenceOf } from "@/lib/errors/error-reference";
import { Button } from "@/components/ui/button";
import { inputClassName } from "@/components/ui/field";
import { SearchIcon } from "@/components/ui/icons";
import { Panel } from "@/components/ui/surface";

export type ErrorFallbackProps = {
  error: unknown;
  retry: () => void;
  title?: string;
  description?: string;
  testId?: string;
};

/**
 * Fallback genérico para error boundaries: nunca muestra mensajes internos,
 * stack ni datos de la app; solo una referencia `digest` opcional. Ofrece
 * reintentar, buscar en el catálogo y volver a la tienda (dirección de arte §8).
 */
export function ErrorFallback({
  error,
  retry,
  title = "Algo salió mal",
  description = "No pudimos completar la solicitud. Prueba de nuevo en unos minutos.",
  testId,
}: ErrorFallbackProps) {
  const reference = referenceOf(error);

  return (
    <main
      data-testid={testId}
      className="mx-auto flex min-h-[60vh] w-full max-w-2xl flex-1 flex-col justify-center bg-bg px-4 py-10 text-text"
    >
      <Panel as="div" className="flex flex-col gap-5">
        <header className="space-y-2">
          <h1 className="text-h2 font-bold leading-tight tracking-tight text-text">
            {title}
          </h1>
          <p
            role="alert"
            className="rounded-md border border-danger/40 bg-bg px-3 py-2.5 text-sm text-danger"
          >
            {description}
          </p>
        </header>

        {reference ? (
          <p className="text-xs text-muted">
            Referencia:{" "}
            <code className="select-all rounded border border-surface bg-bg px-1.5 py-0.5 font-mono text-text tabular-nums">
              {reference}
            </code>
          </p>
        ) : null}

        <form
          action="/catalogo"
          method="get"
          role="search"
          className="flex w-full flex-col gap-2 sm:flex-row"
        >
          <label htmlFor="error-search" className="sr-only">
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
              id="error-search"
              name="q"
              type="search"
              placeholder="Busca un juego o una gift card"
              className={`${inputClassName} pl-10`}
            />
          </div>
          <Button type="submit" variant="outline" size="md" className="sm:w-auto">
            Buscar
          </Button>
        </form>

        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => retry()} variant="primary" size="md">
            Reintentar
          </Button>
          <Button href="/catalogo" variant="outline" size="md">
            Ir al catálogo
          </Button>
        </div>
      </Panel>
    </main>
  );
}
