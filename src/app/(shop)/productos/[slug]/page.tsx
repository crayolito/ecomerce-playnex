import { Suspense } from "react";
import { notFound } from "next/navigation";
import { CatalogErrorState } from "@/features/category-listing/components/catalog-error-state";
import { ProductDetailClient } from "@/features/product-detail/components/product-detail-client";
import { loadProductDetail } from "@/features/product-detail/data";
import { PRODUCT_NOT_FOUND } from "@/lib/errors/codes";
import { BusinessError } from "@/lib/errors/problem";

export default function ProductDetailPage({ params, searchParams }: PageProps<"/productos/[slug]">) {
  return (
    <Suspense fallback={<ProductDetailFallback />}>
      <ProductDetailBody params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function ProductDetailBody({
  params,
  searchParams,
}: Pick<PageProps<"/productos/[slug]">, "params" | "searchParams">) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const initialVariantId =
    typeof query.variante === "string" && query.variante.trim() !== ""
      ? query.variante.trim()
      : null;
  const initialFieldValues: Record<string, string> = {};
  for (const [key, value] of Object.entries(query)) {
    if (!key.startsWith("dato.")) continue;
    const raw = Array.isArray(value) ? value[0] : value;
    if (typeof raw !== "string") continue;
    const fieldId = key.slice("dato.".length);
    if (fieldId) initialFieldValues[fieldId] = raw;
  }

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
      initialVariantId={initialVariantId}
      initialFieldValues={initialFieldValues}
    />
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
