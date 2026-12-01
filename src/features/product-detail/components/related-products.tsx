import type { RelatedProduct } from "../../../../data/product-detail.types";
import { ProductTileMini } from "./product-tile-mini";

type RelatedProductsProps = {
  products: RelatedProduct[];
  title?: string;
};

/**
 * Debajo de ProductInfo. Mobile: scroll horizontal. Desktop: grid 5–6 cols.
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

      <div
        className={[
          "flex gap-4 overflow-x-auto pb-2 [scrollbar-width:thin]",
          "sm:grid sm:grid-cols-5 sm:overflow-visible sm:pb-0 lg:grid-cols-6",
        ].join(" ")}
      >
        {products.map((product) => (
          <ProductTileMini key={product.id} product={product} />
        ))}
      </div>
    </section>
  );
}
