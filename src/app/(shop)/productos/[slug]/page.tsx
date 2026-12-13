import { Suspense } from "react";
import { notFound } from "next/navigation";
import { shopHomeMocks } from "../../../../../data/shop-home";
import { CatalogErrorState } from "@/features/category-listing/components/catalog-error-state";
import { ProductDetailClient } from "@/features/product-detail/components/product-detail-client";
import { loadProductDetail } from "@/features/product-detail/data";
import { PRODUCT_NOT_FOUND } from "@/lib/errors/codes";
import { BusinessError } from "@/lib/errors/problem";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";
import { readStoreCurrencyState } from "@/lib/currency/read-currency";

export default function ProductDetailPage({ params }: PageProps<"/productos/[slug]">) {
  return (
    <Suspense fallback={<ProductPageFallback />}>
      <ProductPageShell params={params} />
    </Suspense>
  );
}

async function ProductPageShell({
  params,
}: Pick<PageProps<"/productos/[slug]">, "params">) {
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
        <Suspense fallback={<ProductDetailFallback />}>
          <ProductDetailBody params={params} />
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

async function ProductDetailBody({ params }: Pick<PageProps<"/productos/[slug]">, "params">) {
  const { slug } = await params;

  let data: Awaited<ReturnType<typeof loadProductDetail>> | null = null;
  let errorCode: string | null = null;
  try {
    data = await loadProductDetail(slug);
  } catch (error) {
    if (!(error instanceof BusinessError)) throw error;
    errorCode = error.code;
  }

  if (errorCode === PRODUCT_NOT_FOUND) notFound();
  if (data === null) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
        <CatalogErrorState code={errorCode ?? PRODUCT_NOT_FOUND} />
      </div>
    );
  }

  return (
    <ProductDetailClient
      key={data.product.id}
      product={data.product}
      relatedProducts={data.relatedProducts}
    />
  );
}

function ProductPageFallback() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-14 w-full bg-surface" aria-hidden="true" />
      <ProductDetailFallback />
    </div>
  );
}

function ProductDetailFallback() {
  return (
    <div className="flex flex-col" aria-busy="true" aria-live="polite">
      <div className="aspect-[3/1] w-full min-h-[176px] bg-surface" />
      <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 pt-8 sm:px-6 md:grid-cols-[minmax(0,1.55fr)_minmax(260px,0.9fr)] md:gap-8">
        <div className="flex flex-col gap-4">
          <div className="h-8 w-2/3 rounded-md bg-surface" />
          <div className="h-24 w-full rounded-md bg-surface" />
        </div>
        <div className="h-80 rounded-2xl bg-surface" />
      </div>
    </div>
  );
}
