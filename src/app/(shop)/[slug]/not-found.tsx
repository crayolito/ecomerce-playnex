import Link from "next/link";
import { Button, buttonClassName } from "@/components/ui/button";
import { inputClassName } from "@/components/ui/field";
import { SearchIcon } from "@/components/ui/icons";
import { Panel } from "@/components/ui/surface";

export default function ContentPageNotFound() {
  return (
    <main
      data-testid="content-page-not-found"
      className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-16 sm:px-6 sm:py-24"
    >
      <Panel as="div" className="flex flex-col gap-5">
        <header className="space-y-2">
          <h1 className="text-h1 font-bold leading-tight tracking-tight text-text">
            Página no encontrada
          </h1>
          <p className="max-w-lg text-base leading-relaxed text-muted">
            La página que buscas no existe o no está disponible. Puedes buscar el
            juego o la gift card que necesitas o volver al inicio.
          </p>
        </header>

        <form
          action="/catalogo"
          method="get"
          role="search"
          className="flex w-full flex-col gap-2 sm:max-w-lg sm:flex-row"
        >
          <label htmlFor="not-found-q" className="sr-only">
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
              id="not-found-q"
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
          <Button href="/catalogo" variant="primary" size="md">
            Ir al catálogo
          </Button>
          <Link href="/" className={buttonClassName("outline", "md")}>
            Volver al inicio
          </Link>
        </div>
      </Panel>
    </main>
  );
}
