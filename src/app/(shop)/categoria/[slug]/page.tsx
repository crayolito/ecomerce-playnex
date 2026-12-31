import type { Metadata } from "next";
import { Suspense } from "react";
import { CatalogListing } from "@/features/category-listing/components/catalog-listing";
import { loadCategoryOrThrow } from "@/features/category-listing/data";
import { parsePageParam } from "@/features/category-listing/lib/catalog-queries";
import { CATALOG_UNAVAILABLE, CATEGORY_NOT_FOUND } from "@/lib/errors/codes";
import { BusinessError } from "@/lib/errors/problem";

export async function generateMetadata({
  params,
}: Pick<PageProps<"/categoria/[slug]">, "params">): Promise<Metadata> {
  const { slug } = await params;
  try {
    const category = await loadCategoryOrThrow(slug);
    return category.description ? { description: category.description } : {};
  } catch (error) {
    if (
      error instanceof BusinessError &&
      (error.code === CATEGORY_NOT_FOUND || error.code === CATALOG_UNAVAILABLE)
    ) {
      return {};
    }
    throw error;
  }
}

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
