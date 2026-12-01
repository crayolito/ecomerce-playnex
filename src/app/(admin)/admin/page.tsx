import Link from "next/link";

export default function AdminHomePage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-6 py-12">
      <div className="rounded-2xl border border-surface bg-surface p-6 shadow-elevate-md sm:p-8">
        <h1 className="text-2xl font-semibold tracking-tight text-text">Admin</h1>
        <p className="mt-3 text-sm font-normal leading-relaxed text-muted">
          Panel de administración — placeholder. Sin autenticación ni operaciones
          aún.
        </p>
        <Link
          href="/"
          className="elevate-interactive mt-6 inline-flex min-h-11 items-center justify-center rounded-lg bg-action px-5 text-sm font-medium text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          Volver a la tienda
        </Link>
      </div>
    </main>
  );
}
