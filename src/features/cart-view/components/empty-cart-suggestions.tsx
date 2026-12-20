import { loadCatalogPage } from "../../category-listing/data";
import { ProductCard } from "../../shop-home/components/product-card";

/**
 * 4 productos populares con arte real para el carrito vacío (dirección de arte §3).
 * Server component: usa el arte de portada y el precio real vía PriceSlot.
 */
export async function EmptyCartSuggestions() {
  let items: Awaited<ReturnType<typeof loadCatalogPage>>["items"] = [];
  try {
    const page = await loadCatalogPage({ page: 1, pageSize: 4 });
    items = page.items.slice(0, 4);
  } catch {
    items = [];
  }
  if (items.length === 0) return null;

  return (
    <section aria-labelledby="empty-cart-suggestions-heading" className="flex w-full flex-col gap-4">
      <h2 id="empty-cart-suggestions-heading" className="text-h2 font-semibold tracking-tight text-text">
        Populares en la tienda
      </h2>
      <ul data-testid="empty-cart-suggestions" className="grid grid-cols-2 gap-3 text-left sm:gap-4 lg:grid-cols-4">
        {items.map((product) => (
          <li key={product.id} className="min-w-0">
            <ProductCard product={product} />
          </li>
        ))}
      </ul>
    </section>
  );
}
