import type {
  HeaderCategory,
  Product,
  ProductPlatform,
} from "../../../../data/shop-home.types";
import { amountToCents } from "../../../lib/currency/money";

export type SortKey =
  | "relevancia"
  | "precio-asc"
  | "precio-desc"
  | "mas-vendidos";

export type ProductListFilters = {
  /** Vacío = todas las categorías (cuando el listing no está locked). */
  categoryIds: string[];
  /** Inclusive; null = sin piso. */
  priceMinCents: number | null;
  /** Inclusive; null = sin techo. */
  priceMaxCents: number | null;
  /** Vacío = todas las platforms. */
  platforms: ProductPlatform[];
  sort: SortKey;
};

const BEST_SELLER_BADGES = new Set(["mas-vendido", "top-ventas"]);

function isBestSeller(product: Product): boolean {
  return product.badge !== null && BEST_SELLER_BADGES.has(product.badge);
}

function matchesCategory(
  product: Product,
  categoryIds: string[],
  categories: HeaderCategory[],
): boolean {
  if (categoryIds.length === 0) return true;
  const labels = new Set(
    categories
      .filter((category) => categoryIds.includes(category.id))
      .map((category) => category.label),
  );
  return labels.has(product.category);
}

function compareByName(a: Product, b: Product): number {
  return a.name.localeCompare(b.name);
}

export function filterAndSortProducts(
  products: Product[],
  filters: ProductListFilters,
  categories: HeaderCategory[] = [],
): Product[] {
  const platformSet =
    filters.platforms.length > 0 ? new Set(filters.platforms) : null;

  const filtered = products.filter((product) => {
    if (!matchesCategory(product, filters.categoryIds, categories)) {
      return false;
    }
    if (
      filters.priceMinCents !== null &&
      amountToCents(product.price.amount) < filters.priceMinCents
    ) {
      return false;
    }
    if (
      filters.priceMaxCents !== null &&
      amountToCents(product.price.amount) > filters.priceMaxCents
    ) {
      return false;
    }
    if (platformSet && !platformSet.has(product.platform)) {
      return false;
    }
    return true;
  });

  if (filters.sort === "relevancia") {
    return filtered;
  }

  const sorted = filtered.slice();

  if (filters.sort === "precio-asc") {
    sorted.sort((a, b) => {
      const byPrice = amountToCents(a.price.amount) - amountToCents(b.price.amount);
      return byPrice !== 0 ? byPrice : compareByName(a, b);
    });
    return sorted;
  }

  if (filters.sort === "precio-desc") {
    sorted.sort((a, b) => {
      const byPrice = amountToCents(b.price.amount) - amountToCents(a.price.amount);
      return byPrice !== 0 ? byPrice : compareByName(a, b);
    });
    return sorted;
  }

  // mas-vendidos: soldCount desc → badge bestseller → name
  sorted.sort((a, b) => {
    const bySold = b.soldCount - a.soldCount;
    if (bySold !== 0) return bySold;
    const aBest = isBestSeller(a);
    const bBest = isBestSeller(b);
    if (aBest !== bBest) return aBest ? -1 : 1;
    return compareByName(a, b);
  });
  return sorted;
}
