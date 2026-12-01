import type { RelatedProduct } from "../../../../data/product-detail.types";
import { ProductTileMini } from "./product-tile-mini";

type RelatedProductsProps = {
  products: RelatedProduct[];
  /** Categoría del producto actual — título compacto "Más en …" */
  category: string;
};

/**
 * Grid fijo (2 / 4–5). Título corto: no el copy largo de marketing.
 */
export function RelatedProducts({ products, category }: RelatedProductsProps) {
  if (products.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="related-products-heading"
      className="mt-6 flex flex-col gap-3 border-t border-surface pt-6"
      data-testid="related-products"
    >
      <h2
        id="related-products-heading"
        className="text-sm font-medium text-muted"
      >
        Más en {category}
      </h2>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
        {products.map((product) => (
          <ProductTileMini key={product.id} product={product} />
        ))}
      </div>
    </section>
  );
}
