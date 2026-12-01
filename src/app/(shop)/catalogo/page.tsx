import { Suspense } from "react";
import { shopHomeMocks } from "../../../../data/shop-home";
import { CategoryListingClient } from "@/features/category-listing/components/category-listing-client";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";

export default function CatalogoPage() {
  const {
    cartCount,
    currencyLabel,
    walletBalanceCentavos,
    categories,
    activePromo,
    products,
    footerGroups,
    footerDescription,
    copyright,
  } = shopHomeMocks;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <StoreHeader
        categories={categories}
        currencyLabel={currencyLabel}
        walletBalanceCentavos={walletBalanceCentavos}
        cartCount={cartCount}
        activePromo={activePromo}
      />

      <main className="flex w-full flex-1 flex-col">
        <Suspense fallback={<CatalogListingFallback />}>
          <CategoryListingClient
            categories={categories}
            products={products}
            initialCategoryId={null}
          />
        </Suspense>
      </main>

      <StoreFooter
        description={footerDescription}
        groups={footerGroups}
        copyright={copyright}
      />
    </div>
  );
}

function CatalogListingFallback() {
  return (
    <div
      className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-4 py-10 sm:px-6"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="flex flex-col gap-3">
        <div className="h-3 w-24 rounded bg-surface" />
        <div className="h-10 w-2/3 max-w-sm rounded-md bg-surface" />
        <div className="h-4 w-full max-w-md rounded bg-surface" />
      </div>
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-8">
        <div className="h-64 w-full shrink-0 rounded-xl bg-surface lg:w-1/4" />
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <div className="aspect-[4/3] rounded-xl bg-surface" />
          <div className="aspect-[4/3] rounded-xl bg-surface" />
          <div className="aspect-[4/3] rounded-xl bg-surface" />
          <div className="aspect-[4/3] rounded-xl bg-surface" />
        </div>
      </div>
    </div>
  );
}
