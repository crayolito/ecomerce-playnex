import type { RelatedProduct } from "../../../../data/product-detail.types";
import { ProductTileMini } from "./product-tile-mini";

type RelatedProductsProps = {
  products: RelatedProduct[];
  category: string;
};

/**
 * Una sola fila compacta: pocos ítems, sin forzar scroll largo.
 */
export function RelatedProducts({ products, category }: RelatedProductsProps) {
  if (products.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="related-products-heading"
      className="flex flex-col gap-3 border-t border-surface pt-6"
      data-testid="related-products"
    >
      <h2
        id="related-products-heading"
        className="text-sm font-semibold text-text"
      >
        También te puede interesar · {category}
      </h2>

      <div className="grid grid-cols-4 gap-3 sm:grid-cols-5 md:grid-cols-6">
        {products.map((product) => (
          <ProductTileMini key={product.id} product={product} />
        ))}
      </div>
    </section>
  );
}
