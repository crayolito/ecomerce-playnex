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
    categories,
    footerGroups,
    footerDescription,
    copyright,
  } = shopHomeMocks;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <StoreHeader
        categories={categories}
        currencyLabel={currencyLabel}
        cartCount={cartCount}
      />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-8 pt-4 sm:px-6 sm:pt-5">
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
    <div
      className="grid gap-8 lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)]"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="flex flex-col gap-4">
        <div className="aspect-[5/3] w-full rounded-2xl bg-surface" />
        <div className="h-8 w-2/3 rounded-md bg-surface" />
        <div className="h-24 w-full rounded-md bg-surface" />
      </div>
      <div className="h-80 rounded-2xl bg-surface" />
    </div>
  );
}
