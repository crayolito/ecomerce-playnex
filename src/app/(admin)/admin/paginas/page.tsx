import { redirect } from "next/navigation";
import { listContentPagesAction } from "@/features/admin/actions/content-pages";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { AdminContentPagesView } from "@/features/admin/components/admin-content-pages-view";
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
  return Number.isInteger(value) && value >= 1 && value <= 500 ? value : 1;
}

/** `/admin/paginas` (AC-PG-23): listado real 20/p con authz de servidor. */
export default async function AdminPaginasPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  const params = await searchParams;
  const page = toPage(single(params.page));
  const result = await listContentPagesAction({ page });
  if (!result.ok) {
    return (
      <main data-testid="admin-paginas" className={ADMIN_PAGE_CLASS}>
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Páginas</h1>
        <ConfigAlert tone="error">
          No se pudieron cargar las páginas ({result.error.code}: {defaultTitleForCode(result.error.code)} · ref.{" "}
          {result.error.correlationId}).
        </ConfigAlert>
      </main>
    );
  }
  return <AdminContentPagesView initial={result.data} />;
}
