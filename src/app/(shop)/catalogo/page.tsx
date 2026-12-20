import { Suspense } from "react";
import { CatalogListing } from "@/features/category-listing/components/catalog-listing";
import {
  parsePageParam,
  parseSearchQuery,
} from "@/features/category-listing/lib/catalog-queries";

export default function CatalogoPage({ searchParams }: PageProps<"/catalogo">) {
  return (
    <Suspense fallback={<CatalogListingFallback />}>
      <CatalogoBody searchParams={searchParams} />
    </Suspense>
  );
}

async function CatalogoBody({ searchParams }: Pick<PageProps<"/catalogo">, "searchParams">) {
  const { page, q } = await searchParams;
  return (
    <CatalogListing
      categorySlug={null}
      page={parsePageParam(page)}
      q={parseSearchQuery(q)}
    />
  );
}

function CatalogListingFallback() {
  return (
    <div
      className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 sm:gap-8 sm:px-6 sm:py-10"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="flex flex-col gap-3">
        <div className="h-3 w-24 rounded-sm bg-surface" />
        <div className="h-10 w-2/3 max-w-sm rounded-md bg-surface" />
        <div className="h-11 w-full max-w-xl rounded-md bg-surface" />
      </div>
      <div className="grid min-w-0 flex-1 grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="aspect-[4/5] rounded-lg bg-surface" />
        <div className="aspect-[4/5] rounded-lg bg-surface" />
        <div className="aspect-[4/5] rounded-lg bg-surface" />
        <div className="aspect-[4/5] rounded-lg bg-surface" />
      </div>
    </div>
  );
}
