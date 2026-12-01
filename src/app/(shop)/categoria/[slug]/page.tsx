import { Suspense } from "react";
import { notFound } from "next/navigation";
import { shopHomeMocks } from "../../../../../data/shop-home";
import { CategoryListingClient } from "@/features/category-listing/components/category-listing-client";
import {
  getCategoryBySlug,
  getProductsForCategory,
} from "@/features/category-listing/lib/resolve-category-products";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";

type CategoriaPageProps = {
  params: Promise<{ slug: string }>;
};

export function generateStaticParams() {
  return shopHomeMocks.categories.map((category) => ({ slug: category.id }));
}

export default function CategoriaPage({ params }: CategoriaPageProps) {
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
        <Suspense fallback={<CategoriaListingFallback />}>
          <CategoriaListingBody params={params} />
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

async function CategoriaListingBody({ params }: CategoriaPageProps) {
  const { slug } = await params;
  const category = getCategoryBySlug(shopHomeMocks.categories, slug);

  if (!category) {
    notFound();
  }

  const products = getProductsForCategory(shopHomeMocks.products, category);

  return (
    <CategoryListingClient
      categories={shopHomeMocks.categories}
      products={products}
      initialCategoryId={slug}
    />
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
