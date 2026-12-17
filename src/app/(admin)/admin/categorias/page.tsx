import { Suspense } from "react";
import { redirect } from "next/navigation";
import { listCategoriesAction } from "@/features/admin/actions/category-actions";
import { AdminCategoriesView } from "@/features/admin/components/admin-categories-view";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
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

function CategoriesFallback() {
  return (
    <div className={ADMIN_PAGE_CLASS} aria-busy="true">
      <div className="h-8 w-40 animate-pulse rounded-lg bg-surface" />
      <div className="h-12 animate-pulse rounded-xl bg-surface" />
      <div className="h-64 animate-pulse rounded-xl bg-surface" />
    </div>
  );
}

async function CategoriesData({ searchParams }: { searchParams: SearchParams }) {
  const page = toPage(single(searchParams.page));
  const categories = await listCategoriesAction({ page });

  if (!categories.ok) {
    return (
      <div className={ADMIN_PAGE_CLASS}>
        <ConfigAlert tone="error">
          No se pudieron cargar las categorías ({categories.error.code}:{" "}
          {defaultTitleForCode(categories.error.code)} · ref. {categories.error.correlationId}).
        </ConfigAlert>
      </div>
    );
  }

  return <AdminCategoriesView initial={categories.data} />;
}

/**
 * `/admin/categorias` — CRUD de categorías con descripción e imagen.
 * Authz del layout + defensa en profundidad: sin sesión `/login`, rol no-admin `/`.
 */
export default async function AdminCategoriasPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  const params = await searchParams;

  return (
    <Suspense fallback={<CategoriesFallback />}>
      <CategoriesData searchParams={params} />
    </Suspense>
  );
}
