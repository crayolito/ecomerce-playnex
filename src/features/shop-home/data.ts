import "server-only";
import type { CatalogCardProduct } from "../../../data/shop-home.types";
import { loadCatalogPage } from "../category-listing/data";

export const HOME_FEATURED_LIMIT = 8;

/** Destacados del home (`products.is_featured`); misma regla de visibilidad que el catálogo. */
export async function loadFeaturedProducts(): Promise<CatalogCardProduct[]> {
  const page = await loadCatalogPage({
    page: 1,
    pageSize: HOME_FEATURED_LIMIT,
    featuredOnly: true,
  });
  return page.items;
}
