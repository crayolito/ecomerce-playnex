import { Suspense } from "react";
import { redirect } from "next/navigation";
import { listCategoryOptionsAction } from "@/features/admin/actions/category-actions";
import { getHomePromoProductIds } from "@/features/admin/actions/home";
import { listProductProvidersAction, listProductsAction } from "@/features/admin/actions/product-actions";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { AdminProductsView } from "@/features/admin/components/admin-products-view";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { getSession } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

function single(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function toPage(raw: string | undefined): number {
  const value = Number(raw ?? "1");
  return Number.isInteger(value) && value > 0 ? value : 1;
}

function ProductsFallback() {
  return (
    <div className={ADMIN_PAGE_CLASS} aria-busy="true">
      <div className="h-8 w-40 animate-pulse rounded-lg bg-surface" />
      <div className="h-12 animate-pulse rounded-xl bg-surface" />
      <div className="h-64 animate-pulse rounded-xl bg-surface" />
    </div>
  );
}

/** AC-PROD-01/02/12: lectura real con filtros de la URL; errores por `code`, sin `detail`. */
async function ProductsData({ searchParams }: { searchParams: SearchParams }) {
  const q = single(searchParams.q)?.trim() ?? "";
  const status = single(searchParams.status) ?? "";
  const category = single(searchParams.category) ?? "";
  const provider = single(searchParams.provider) ?? "";
  const stock = single(searchParams.stock) ?? "";
  const variants = single(searchParams.variants) ?? "";
  const page = toPage(single(searchParams.page));

  const [products, categories, providers, homePromo] = await Promise.all([
    listProductsAction({
      page,
      q: q === "" ? undefined : q,
      status: status === "" ? undefined : status,
      category: category === "" ? undefined : category,
      provider: provider === "" ? undefined : provider,
      stock: stock === "" ? undefined : stock,
      variants: variants === "" ? undefined : variants,
    }),
    listCategoryOptionsAction(),
    listProductProvidersAction(),
    getHomePromoProductIds(),
  ]);

  if (!products.ok) {
    return (
      <div className={ADMIN_PAGE_CLASS}>
        <ConfigAlert tone="error">
          No se pudo cargar el catálogo ({products.error.code}: {defaultTitleForCode(products.error.code)} · ref.{" "}
          {products.error.correlationId}).
        </ConfigAlert>
      </div>
    );
  }

  return (
    <AdminProductsView
      initial={products.data}
      categories={categories.ok ? categories.data : []}
      providers={providers.ok ? providers.data : []}
      homeFeaturedIds={homePromo.ok ? homePromo.data : []}
      filters={{ q, status, category, provider, stock, variants }}
      cloudName={process.env.CLOUDINARY_CLOUD_NAME ?? null}
    />
  );
}

/**
 * `/admin/productos` (AC-PROD-01..13). Authz del layout + defensa en profundidad:
 * sin sesión `/login`, rol no-admin `/`.
 */
export default async function AdminProductosPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  const params = await searchParams;

  return (
    <Suspense fallback={<ProductsFallback />}>
      <ProductsData searchParams={params} />
    </Suspense>
  );
}
