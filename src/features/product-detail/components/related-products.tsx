import type { RelatedProduct } from "../../../../data/product-detail.types";
import { ProductTileMini } from "./product-tile-mini";

type RelatedProductsProps = {
  products: RelatedProduct[];
  title?: string;
};

/**
 * Debajo de ProductInfo. Grid fijo (sin carrusel): 2 cols móvil, 4–5 desktop.
 */
export function RelatedProducts({
  products,
  title = "También te puede interesar",
}: RelatedProductsProps) {
  if (products.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="related-products-heading"
      className="mt-10 flex flex-col gap-4 border-t border-surface pt-10"
      data-testid="related-products"
    >
      <h2
        id="related-products-heading"
        className="text-lg font-semibold text-text"
      >
        {title}
      </h2>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-5">
        {products.map((product) => (
          <ProductTileMini key={product.id} product={product} />
        ))}
      </div>
    </section>
  );
}
