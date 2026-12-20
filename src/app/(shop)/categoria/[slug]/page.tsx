import { Suspense } from "react";
import { CatalogListing } from "@/features/category-listing/components/catalog-listing";
import { parsePageParam } from "@/features/category-listing/lib/catalog-queries";

export default function CategoriaPage({
  params,
  searchParams,
}: PageProps<"/categoria/[slug]">) {
  return (
    <Suspense fallback={<CategoriaListingFallback />}>
      <CategoriaListingBody params={params} searchParams={searchParams} />
    </Suspense>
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

function CategoriaListingFallback() {
  return (
    <div
      className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 sm:gap-8 sm:px-6 sm:py-10"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="h-36 rounded-lg bg-brand" />
      <div className="grid min-w-0 flex-1 grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="aspect-[4/5] rounded-lg bg-surface" />
        <div className="aspect-[4/5] rounded-lg bg-surface" />
        <div className="aspect-[4/5] rounded-lg bg-surface" />
        <div className="aspect-[4/5] rounded-lg bg-surface" />
      </div>
    </div>
  );
}
