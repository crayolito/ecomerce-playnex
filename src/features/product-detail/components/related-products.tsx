import type { RelatedProduct } from "../../../../data/product-detail.types";
import { ProductTileMini } from "./product-tile-mini";

type RelatedProductsProps = {
  products: RelatedProduct[];
  category: string;
};

/**
 * Grid fijo 2 / 4–5. Título corto y claro, sin ruido.
 */
export function RelatedProducts({ products, category }: RelatedProductsProps) {
  if (products.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="related-products-heading"
      className="mt-8 flex flex-col gap-4 border-t border-surface pt-8"
      data-testid="related-products"
    >
      <h2
        id="related-products-heading"
        className="text-base font-semibold text-text"
      >
        Similares · {category}
      </h2>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-5">
        {products.map((product) => (
          <ProductTileMini key={product.id} product={product} />
        ))}
      </div>
    </section>
  );
}
