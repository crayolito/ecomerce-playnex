import { Suspense } from "react";
import { redirect } from "next/navigation";
import { listInventory } from "@/features/admin/application/list-inventory";
import { AdminInventoryView } from "@/features/admin/components/admin-inventory-view";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { adminDeps } from "@/features/admin/data/admin-runtime";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { getSession } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

function InventoryFallback() {
  return (
    <div className={ADMIN_PAGE_CLASS} aria-busy="true">
      <div className="h-8 w-48 animate-pulse rounded-lg bg-surface" />
      <div className="h-64 animate-pulse rounded-xl bg-surface" />
    </div>
  );
}

async function InventoryData() {
  const result = await listInventory(adminDeps());
  if (!result.ok) {
    return (
      <div className={ADMIN_PAGE_CLASS}>
        <ConfigAlert tone="error">
          No se pudo cargar el inventario ({result.error.code}: {defaultTitleForCode(result.error.code)} · ref.{" "}
          {result.error.correlationId}).
        </ConfigAlert>
      </div>
    );
  }
  return <AdminInventoryView initial={result.data} />;
}

/**
 * `/admin/inventario` (AC-INV-10/11). Authz en servidor como defensa en
 * profundidad sobre el layout: sin sesión `/login`, rol no-admin `/`.
 */
export default async function AdminInventarioPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  return (
    <Suspense fallback={<InventoryFallback />}>
      <InventoryData />
    </Suspense>
  );
}
