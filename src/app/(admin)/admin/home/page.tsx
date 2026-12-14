import { redirect } from "next/navigation";
import { AdminHomeView } from "@/features/admin/components/admin-home-view";
import { adminDeps } from "@/features/admin/data/admin-runtime";
import { getHomeEditorData } from "@/features/admin/data/home";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import { FORBIDDEN, UNAUTHENTICATED } from "@/lib/errors/codes";
import { consoleSecuritySink } from "@/lib/log/security-event";
import { getSession } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

export default async function AdminHomePage() {
  const session = await getSession({ touch: false });
  if (!session || session.role !== "admin") {
    consoleSecuritySink({
      event: session ? "authz_denied" : "authn_missing",
      action: "admin.home.editor",
      userId: session?.userId ?? null,
      ip: null,
      at: new Date().toISOString(),
    });
    redirect(session ? "/" : "/login");
  }
  const result = await getHomeEditorData(adminDeps());
  if (!result.ok) {
    if (result.error.code === UNAUTHENTICATED) redirect("/login");
    if (result.error.code === FORBIDDEN) redirect("/");
    return (
      <div className={ADMIN_PAGE_CLASS}>
        <p role="alert" className="rounded-lg border border-danger/40 p-3 text-sm text-danger">
          No se pudo cargar el editor del home ({result.error.code} · ref. {result.error.correlationId})
        </p>
      </div>
    );
  }
  return <AdminHomeView initial={result.data} />;
}
