import Link from "next/link";
import { ProductImage } from "@/components/ui/product-image";
import type { ResolvedCategoryTile } from "../data/home-view-types";
import { CategoryIcon } from "./category-icon";

type CategoryTilesProps = {
  categories: readonly ResolvedCategoryTile[];
};

/**
 * Categorías como tiles grandes con arte real (dirección de arte §1, §3):
 * la portada del producto más representativo de cada categoría a sangre y el
 * nombre en bloque. Sin íconos en círculo ni cards genéricas.
 */
export function CategoryTiles({ categories }: CategoryTilesProps) {
  if (categories.length === 0) return null;

  return (
    <section
      aria-labelledby="categories-heading"
      className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12"
    >
      <div className="mb-6 flex items-end justify-between gap-4 sm:mb-8">
        <h2
          id="categories-heading"
          className="text-h2 font-semibold tracking-tight text-text"
        >
          Explora por categoría
        </h2>
        <Link
          href="/catalogo"
          className="inline-flex min-h-11 shrink-0 items-center text-sm font-medium text-action-text transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          Ver todo
        </Link>
      </div>

      <ul className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3">
        {categories.map((category) => (
          <li key={category.id} className="min-w-0">
            <Link
              href={category.href}
              data-testid="category-tile"
              className="group relative flex aspect-[16/10] flex-col justify-end overflow-hidden rounded-lg border border-white/10 bg-brand shadow-elevate-sm transition-[border-color,box-shadow] duration-150 ease-out hover:border-white/25 hover:shadow-elevate-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action motion-reduce:transition-none"
            >
              {category.imageSrc ? (
                <ProductImage
                  src={category.imageSrc}
                  alt={category.imageAlt}
                  name={category.label}
                  aspectClassName="absolute inset-0 h-full w-full rounded-none"
                  className="rounded-none"
                  fallbackSize="md"
                />
              ) : (
                <span
                  aria-hidden="true"
                  className="absolute inset-0 flex items-center justify-center text-text/80"
                >
                  <CategoryIcon id={category.icon} className="h-12 w-12" />
                </span>
              )}
              {category.imageSrc ? (
                <div
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 bg-brand px-3 py-2 sm:px-4 sm:py-3"
                >
                  <p className="text-base font-semibold leading-tight text-text sm:text-h3">
                    {category.label}
                  </p>
                </div>
              ) : (
                <div className="relative bg-brand px-3 py-2 sm:px-4 sm:py-3">
                  <p className="text-base font-semibold leading-tight text-text sm:text-h3">
                    {category.label}
                  </p>
                </div>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
