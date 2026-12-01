import type { RelatedProduct } from "../../../../data/product-detail.types";
import { ProductTileMini } from "./product-tile-mini";

type RelatedProductsProps = {
  products: RelatedProduct[];
  category: string;
};

/**
 * Grid fijo (no carrusel): 2 cols móvil, 4–5 desktop.
 */
export function RelatedProducts({ products, category }: RelatedProductsProps) {
  if (products.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="related-products-heading"
      className="flex flex-col gap-3 border-t border-surface pt-5 sm:pt-6"
      data-testid="related-products"
    >
      <h2
        id="related-products-heading"
        className="text-sm font-semibold text-text"
      >
        También te puede interesar · {category}
      </h2>

      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 md:grid-cols-4 lg:grid-cols-5">
        {products.map((product) => (
          <ProductTileMini key={product.id} product={product} />
        ))}
      </div>
    </section>
  );
}
