import { Suspense } from "react";
import { notFound } from "next/navigation";
import {
  getProductById,
  productDetailMocks,
} from "../../../../../data/product-detail";
import { shopHomeMocks } from "../../../../../data/shop-home";
import { ProductDetailClient } from "@/features/product-detail/components/product-detail-client";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";

type ProductDetailPageProps = {
  params: Promise<{ id: string }>;
};

export function generateStaticParams() {
  return productDetailMocks.products.map((product) => ({ id: product.id }));
}

export default function ProductDetailPage({ params }: ProductDetailPageProps) {
  const {
    cartCount,
    currencyLabel,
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
        currencyLabel={currencyLabel}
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

async function ProductDetailBody({ params }: ProductDetailPageProps) {
  const { id } = await params;
  const product = getProductById(id);

  if (!product) {
    notFound();
  }

  return <ProductDetailClient product={product} />;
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
