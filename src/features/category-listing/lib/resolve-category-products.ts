import type { HeaderCategory, Product } from "../../../../data/shop-home.types";

/**
 * Puente slug URL → categoría: el slug es HeaderCategory.id, no el label.
 */
export function getCategoryBySlug(
  categories: HeaderCategory[],
  slug: string,
): HeaderCategory | undefined {
  return categories.find((category) => category.id === slug);
}

/**
 * Productos de la categoría por label legible (Product.category === label).
 * Prohibido filtrar con product.category === slug.
 */
export function getProductsForCategory(
  products: Product[],
  category: HeaderCategory,
): Product[] {
  return products.filter((product) => product.category === category.label);
}
