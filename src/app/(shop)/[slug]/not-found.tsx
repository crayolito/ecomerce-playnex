import Link from "next/link";

export default function ContentPageNotFound() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-4 py-16 sm:px-6 sm:py-24">
      <p className="text-xs font-medium uppercase tracking-wide text-muted">Error 404</p>
      <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
        Página no encontrada
      </h1>
      <p className="text-sm text-muted">
        La página que buscás no existe o no está disponible.
      </p>
      <Link
        href="/"
        className="w-fit rounded-lg border border-surface px-3 py-2 text-sm text-text hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
      >
        Volver al inicio
      </Link>
    </main>
  );
}
