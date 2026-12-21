import { notFound, redirect } from "next/navigation";
import { listCategoryOptionsAction } from "@/features/admin/actions/category-actions";
import { listFxRatesAction } from "@/features/admin/actions/fx-actions";
import { getProductAction } from "@/features/admin/actions/product-actions";
import { readSettingsAction } from "@/features/admin/actions/settings-actions";
import { AdminProductEditorView } from "@/features/admin/components/admin-product-editor-view";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { getSession } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

function single(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function safeReturnTo(raw: string | undefined): string {
  if (!raw) return "/admin/productos";
  if (raw.includes("\\") || raw.startsWith("//")) return "/admin/productos";
  if (raw === "/admin/productos" || raw.startsWith("/admin/productos?")) return raw;
  return "/admin/productos";
}

/**
 * `/admin/productos/[id]` (S8): edición en página dedicada con pestañas
 * Producto/Variantes, datos reales por id y authz de servidor.
 */
export default async function AdminProductoEditarPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  const [{ id }, query] = await Promise.all([params, searchParams]);
  const [product, categories, fx, settings] = await Promise.all([
    getProductAction({ id }),
    listCategoryOptionsAction(),
    listFxRatesAction(),
    readSettingsAction(),
  ]);

  if (!product.ok) {
    if (product.error.code === "PRODUCT_NOT_FOUND" || product.error.code === "VALIDATION_FAILED") {
      notFound();
    }
    return (
      <main data-testid="admin-product-page" className={ADMIN_PAGE_CLASS}>
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Editar producto</h1>
        <ConfigAlert tone="error">
          No se pudo cargar el producto ({product.error.code}: {defaultTitleForCode(product.error.code)} · ref.{" "}
          {product.error.correlationId}).
        </ConfigAlert>
      </main>
    );
  }
  if (product.data === null) notFound();

  const initialTab = single(query.tab) === "variants" ? "variants" : "product";
  const usdToBobRate = fx.ok ? (fx.data[0]?.rate ?? null) : null;
  const priceRoundingStep = settings.ok ? settings.data.priceRoundingStep : "1";

  return (
    <main data-testid="admin-product-page" className={ADMIN_PAGE_CLASS}>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Editar producto</h1>
        <p className="text-sm text-muted">{product.data.title}</p>
      </div>
      <AdminProductEditorView
        key={product.data.id}
        row={product.data}
        categories={categories.ok ? categories.data : []}
        cloudName={process.env.CLOUDINARY_CLOUD_NAME ?? null}
        usdToBobRate={usdToBobRate}
        priceRoundingStep={priceRoundingStep}
        initialTab={initialTab}
        returnTo={safeReturnTo(single(query.volver))}
      />
    </main>
  );
}
