import Link from "next/link";
import type { ResolvedPromoItem } from "../data/home-view-types";
import { ProductCard } from "./product-card";

type ProductsSectionProps = {
  title: string;
  subtitle: string;
  items: readonly ResolvedPromoItem[];
};

export function ProductsSection({
  title,
  subtitle,
  items,
}: ProductsSectionProps) {
  if (items.length === 0) return null;

  return (
    <section
      aria-labelledby="products-heading"
      className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12"
    >
      <div className="mb-6 flex flex-col gap-2 sm:mb-8 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <h2
            id="products-heading"
            className="text-h2 font-semibold tracking-tight text-text"
          >
            {title}
          </h2>
          <p className="mt-2 max-w-xl text-sm text-muted">{subtitle}</p>
        </div>
        <Link
          href="/catalogo"
          className="inline-flex min-h-11 shrink-0 items-center text-sm font-medium text-action-text transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          Ver todo el catálogo
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {items.map((item) => (
          <ProductCard
            key={item.id}
            product={item.product}
            ribbon={item.ribbon}
            badge={item.badge}
            displayPrice={item.displayPrice}
          />
        ))}
      </div>
    </section>
  );
}
