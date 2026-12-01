import Link from "next/link";

export default function AdminHomePage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-6 py-12">
      <h1 className="text-2xl font-semibold tracking-tight text-text">Admin</h1>
      <p className="text-sm font-normal text-muted">
        Panel de administración — placeholder. Sin autenticación ni operaciones
        aún.
      </p>
      <Link
        href="/"
        className="w-fit text-sm text-action transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
      >
        Volver a la tienda
      </Link>
    </main>
  );
}
