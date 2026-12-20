import type { CatalogCardProduct } from "../../../../data/shop-home.types";
import { ProductCard } from "@/features/shop-home/components/product-card";

type CategoryProductGridProps = {
  products: CatalogCardProduct[];
};

export function CategoryProductGrid({ products }: CategoryProductGridProps) {
  return (
    <ul
      data-testid="category-product-grid"
      className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
    >
      {products.map((product) => (
        <li key={product.id} className="min-w-0">
          <ProductCard product={product} />
        </li>
      ))}
    </ul>
  );
}
