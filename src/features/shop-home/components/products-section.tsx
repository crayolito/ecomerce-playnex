import type { Product } from "../../../../data/shop-home.types";
import { ProductCard } from "./product-card";

type ProductsSectionProps = {
  title: string;
  subtitle: string;
  products: Product[];
};

export function ProductsSection({
  title,
  subtitle,
  products,
}: ProductsSectionProps) {
  return (
    <section aria-labelledby="products-heading" className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="products-heading" className="text-2xl font-semibold text-text">
            {title}
          </h2>
          <p className="mt-2 max-w-xl text-sm text-muted">{subtitle}</p>
        </div>
        <a
          href="#"
          className="shrink-0 text-sm font-medium text-action transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          Ver todas las ofertas
        </a>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {products.map((product) => (
          <ProductCard key={product.id} product={product} />
        ))}
      </div>
    </section>
  );
}
