import { Suspense } from "react";
import { shopHomeMocks } from "../../../../../data/shop-home";
import { CatalogListing } from "@/features/category-listing/components/catalog-listing";
import { parsePageParam } from "@/features/category-listing/lib/catalog-queries";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";
import { readStoreCurrencyState } from "@/lib/currency/read-currency";

export default function CategoriaPage({
  params,
  searchParams,
}: PageProps<"/categoria/[slug]">) {
  return (
    <Suspense fallback={<CategoriaFallback />}>
      <CategoriaShell params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function CategoriaShell({
  params,
  searchParams,
}: Pick<PageProps<"/categoria/[slug]">, "params" | "searchParams">) {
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
        <Suspense fallback={<CategoriaListingFallback />}>
          <CategoriaListingBody params={params} searchParams={searchParams} />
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

async function CategoriaListingBody({
  params,
  searchParams,
}: Pick<PageProps<"/categoria/[slug]">, "params" | "searchParams">) {
  const [{ slug }, { page }] = await Promise.all([params, searchParams]);
  // Slug inexistente/oculto/borrado: CatalogListing responde notFound().
  return <CatalogListing categorySlug={slug} page={parsePageParam(page)} />;
}

function CategoriaFallback() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-14 w-full bg-surface" aria-hidden="true" />
      <CategoriaListingFallback />
    </div>
  );
}

function CategoriaListingFallback() {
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
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
          <div className="aspect-[4/3] rounded-xl bg-surface" />
          <div className="aspect-[4/3] rounded-xl bg-surface" />
          <div className="aspect-[4/3] rounded-xl bg-surface" />
          <div className="aspect-[4/3] rounded-xl bg-surface" />
        </div>
      </div>
    </div>
  );
}
