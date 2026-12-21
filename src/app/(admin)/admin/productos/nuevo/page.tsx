import { redirect } from "next/navigation";
import { listCategoryOptionsAction } from "@/features/admin/actions/category-actions";
import { listFxRatesAction } from "@/features/admin/actions/fx-actions";
import { readSettingsAction } from "@/features/admin/actions/settings-actions";
import { AdminProductEditorView } from "@/features/admin/components/admin-product-editor-view";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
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
 * `/admin/productos/nuevo` (S8): alta de producto en página dedicada con pestañas
 * Producto/Variantes. Authz de servidor (layout + defensa en profundidad).
 */
export default async function AdminProductoNuevoPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  const [params, fx, settings] = await Promise.all([
    searchParams,
    listFxRatesAction(),
    readSettingsAction(),
  ]);
  const categories = await listCategoryOptionsAction();
  const usdToBobRate = fx.ok ? (fx.data[0]?.rate ?? null) : null;
  const priceRoundingStep = settings.ok ? settings.data.priceRoundingStep : "1";

  return (
    <main data-testid="admin-product-page" className={ADMIN_PAGE_CLASS}>
      <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Nuevo producto</h1>
      <AdminProductEditorView
        row={null}
        categories={categories.ok ? categories.data : []}
        cloudName={process.env.CLOUDINARY_CLOUD_NAME ?? null}
        usdToBobRate={usdToBobRate}
        priceRoundingStep={priceRoundingStep}
        returnTo={safeReturnTo(single(params.volver))}
      />
    </main>
  );
}
