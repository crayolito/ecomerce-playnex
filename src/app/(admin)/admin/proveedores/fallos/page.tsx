import { redirect } from "next/navigation";
import { getAdminFailures } from "@/features/vemper/application/admin-failures";
import { AdminFailuresView } from "@/features/vemper/components/admin-failures-view";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { adminDeps } from "@/features/admin/data/admin-runtime";
import { ADMIN_PAGE_CLASS } from "@/features/admin";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { getSession } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

/**
 * `/admin/proveedores/fallos` (U7.3): cola de encargos `failed` /
 * `requires_action` con la acción "resolver por chat". Sin reintento manual.
 */
export default async function AdminProviderFailuresPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  const failures = await getAdminFailures(adminDeps());
  if (!failures.ok) {
    return (
      <main data-testid="admin-proveedores-fallos" className={ADMIN_PAGE_CLASS}>
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Fallos de proveedores
        </h1>
        <ConfigAlert tone="error">
          No se pudo cargar la cola ({failures.error.code}: {defaultTitleForCode(failures.error.code)}{" "}
          · ref. {failures.error.correlationId}).
        </ConfigAlert>
      </main>
    );
  }

  return (
    <main data-testid="admin-proveedores-fallos" className={ADMIN_PAGE_CLASS}>
      <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
        Fallos de proveedores
      </h1>
      <p className="text-sm text-muted">
        Encargos que necesitan decisión humana. Sin reintento manual: se resuelve con soporte.
      </p>
      <AdminFailuresView failures={failures.data.failures} />
    </main>
  );
}
