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
