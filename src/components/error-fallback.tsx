"use client";

import { referenceOf } from "@/lib/errors/error-reference";

export type ErrorFallbackProps = {
  error: unknown;
  retry: () => void;
  title?: string;
  description?: string;
  testId?: string;
};

/**
 * Fallback genérico para error boundaries: nunca muestra mensajes internos,
 * stack ni datos de la app; solo una referencia `digest` opcional.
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
      className="mx-auto flex min-h-[60vh] w-full max-w-2xl flex-col justify-center px-4 py-10"
    >
      <section className="flex flex-col gap-4 rounded-2xl border border-surface bg-surface p-6 shadow-elevate-md sm:p-8">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          {title}
        </h1>
        <p
          role="alert"
          className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2.5 text-sm text-danger"
        >
          {description}
        </p>
        {reference ? (
          <p className="text-xs text-muted">
            Referencia:{" "}
            <code className="select-all rounded bg-bg px-1.5 py-0.5 font-mono text-text">
              {reference}
            </code>
          </p>
        ) : null}
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => retry()}
            className="elevate-interactive inline-flex min-h-11 items-center justify-center rounded-lg bg-action px-5 py-2.5 text-sm font-medium text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Reintentar
          </button>
        </div>
      </section>
    </main>
  );
}
