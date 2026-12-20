import type { RelatedProduct } from "../../../../data/product-detail.types";
import { ProductTileMini } from "./product-tile-mini";

type RelatedProductsProps = {
  products: RelatedProduct[];
  category: string;
};

/** Grid fijo (no carrusel): 2 cols móvil, 4 desktop. */
export function RelatedProducts({ products, category }: RelatedProductsProps) {
  if (products.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="related-products-heading"
      className="flex flex-col gap-4 border-t border-white/10 pt-6 sm:pt-8"
      data-testid="related-products"
    >
      <h2 id="related-products-heading" className="text-h2 font-semibold tracking-tight text-text">
        También te puede interesar
      </h2>
      <p className="-mt-2 text-sm text-muted">{category}</p>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
        {products.map((product) => (
          <ProductTileMini key={product.id} product={product} />
        ))}
      </div>
    </section>
  );
}
