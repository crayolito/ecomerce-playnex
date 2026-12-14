import { notFound, redirect } from "next/navigation";
import {
  readContentPageAction,
  readContentPageHistoryAction,
} from "@/features/admin/actions/content-pages";
import { AdminContentPageEditor } from "@/features/admin/components/admin-content-page-editor";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { getSession } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

function LoadError({ error }: { error: { code: string; correlationId: string } }) {
  return (
    <main data-testid="admin-page-editor" className={ADMIN_PAGE_CLASS}>
      <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
        Editar página
      </h1>
      <ConfigAlert tone="error">
        No se pudo cargar la página ({error.code}: {defaultTitleForCode(error.code)} · ref.{" "}
        {error.correlationId}).
      </ConfigAlert>
    </main>
  );
}

/** `/admin/paginas/[id]` (U-18): página + historial reales, authz de servidor. */
export default async function AdminPaginaEditorPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  const { id } = await params;
  const pageResult = await readContentPageAction({ id });
  if (!pageResult.ok) {
    if (pageResult.error.code === "PAGE_NOT_FOUND") notFound();
    return <LoadError error={pageResult.error} />;
  }
  const historyResult = await readContentPageHistoryAction({ id, page: 1 });
  if (!historyResult.ok) return <LoadError error={historyResult.error} />;

  return (
    <AdminContentPageEditor
      initialPage={pageResult.data}
      initialHistory={historyResult.data}
    />
  );
}
