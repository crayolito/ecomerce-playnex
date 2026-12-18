import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getAdminProviders } from "@/features/vemper/application/admin-providers";
import { AdminProveedoresView } from "@/features/vemper/components/admin-proveedores-view";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { adminDeps } from "@/features/admin/data/admin-runtime";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { getSession } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

/**
 * `/admin/proveedores` — superficie real de Proveedores v2 (U4.10).
 * Authz en servidor (defensa en profundidad sobre el layout); el mock
 * `adminMocks.suppliers` ya no alimenta esta pantalla.
 */
export default async function AdminProveedoresPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  const providers = await getAdminProviders(adminDeps());
  if (!providers.ok) {
    return (
      <main data-testid="admin-proveedores" className={ADMIN_PAGE_CLASS}>
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Proveedores</h1>
        <ConfigAlert tone="error">
          No se pudo cargar proveedores ({providers.error.code}:{" "}
          {defaultTitleForCode(providers.error.code)} · ref. {providers.error.correlationId}).
        </ConfigAlert>
      </main>
    );
  }

  return (
    <Suspense
      fallback={
        <div className={ADMIN_PAGE_CLASS} aria-busy="true">
          <div className="h-8 w-48 animate-pulse rounded-lg bg-surface" />
          <div className="h-64 animate-pulse rounded-xl bg-surface" />
        </div>
      }
    >
      <AdminProveedoresView data={providers.data} />
    </Suspense>
  );
}
