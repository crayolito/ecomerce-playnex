import { Suspense } from "react";
import { shopHomeMocks } from "../../../../data/shop-home";
import { CatalogListing } from "@/features/category-listing/components/catalog-listing";
import { parsePageParam } from "@/features/category-listing/lib/catalog-queries";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";
import { readStoreCurrencyState } from "@/lib/currency/read-currency";

export default function CatalogoPage({ searchParams }: PageProps<"/catalogo">) {
  return (
    <Suspense fallback={<CatalogoFallback />}>
      <CatalogoShell searchParams={searchParams} />
    </Suspense>
  );
}

async function CatalogoShell({
  searchParams,
}: Pick<PageProps<"/catalogo">, "searchParams">) {
  const currencyState = await readStoreCurrencyState();
  const currency = currencyState.effective ?? currencyState.adminDefault;
  const {
    cartCount,
    walletBalanceCentavos,
    categories,
    activePromo,
    footerGroups,
    footerDescription,
    copyright,
  } = shopHomeMocks;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <StoreHeader
        categories={categories}
        currencyLabel={currency}
        sellableCurrencies={currencyState.sellable}
        walletBalanceCentavos={walletBalanceCentavos}
        cartCount={cartCount}
        activePromo={activePromo}
      />

      <main className="flex w-full flex-1 flex-col">
        <Suspense fallback={<CatalogListingFallback />}>
          <CatalogoBody searchParams={searchParams} />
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

async function CatalogoBody({ searchParams }: Pick<PageProps<"/catalogo">, "searchParams">) {
  const { page } = await searchParams;
  return <CatalogListing categorySlug={null} page={parsePageParam(page)} />;
}

function CatalogoFallback() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-14 w-full bg-surface" aria-hidden="true" />
      <CatalogListingFallback />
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
      </div>
      <div className="grid min-w-0 flex-1 grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
        <div className="aspect-[4/3] rounded-xl bg-surface" />
        <div className="aspect-[4/3] rounded-xl bg-surface" />
        <div className="aspect-[4/3] rounded-xl bg-surface" />
        <div className="aspect-[4/3] rounded-xl bg-surface" />
      </div>
    </div>
  );
}
