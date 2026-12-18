import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AdminEntregasView } from "@/features/admin/components/admin-entregas-view";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import { listAdminDeliveryQueue } from "@/features/entrega/data/admin-queue";
import { getManualAlertMinutes } from "@/features/entrega/data/settings";
import { getPool } from "@/lib/db/pool";
import { consoleSecuritySink } from "@/lib/log/security-event";
import { getSession } from "@/lib/session/get-session";

export default async function AdminEntregasManualesPage() {
  const session = await getSession();
  if (!session || session.role !== "admin") {
    consoleSecuritySink({
      event: session ? "authz_denied" : "authn_missing",
      action: "admin.delivery_queue",
      userId: session?.userId ?? null,
      ip: null,
      at: new Date().toISOString(),
    });
    redirect("/login");
  }

  return (
    <Suspense
      fallback={
        <div className={ADMIN_PAGE_CLASS} aria-busy="true">
          <div className="h-8 w-56 animate-pulse rounded-lg bg-surface" />
          <div className="h-64 animate-pulse rounded-xl bg-surface" />
        </div>
      }
    >
      <EntregasData />
    </Suspense>
  );
}

async function EntregasData() {
  const pool = getPool();
  const [rows, alertMinutes] = await Promise.all([
    listAdminDeliveryQueue(pool),
    getManualAlertMinutes(pool),
  ]);
  return (
    <main data-testid="admin-entregas-manuales" className={ADMIN_PAGE_CLASS}>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Entregas manuales
        </h1>
        <p className="text-sm text-muted">
          Cola de entregas manuales y fallos de fulfillment. Más de {alertMinutes} min en rojo.
        </p>
      </header>
      <AdminEntregasView
        rows={rows}
        alertMinutes={alertMinutes}
        asOfDateTime={new Date().toISOString()}
        hideHeader
      />
    </main>
  );
}
