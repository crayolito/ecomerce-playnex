import { Suspense } from "react";
import { redirect } from "next/navigation";
import { listOrders } from "@/features/admin/application/list-orders";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { AdminOrdersTable } from "@/features/admin/components/admin-orders-table";
import { AdminEntregasView } from "@/features/admin/components/admin-entregas-view";
import { adminDeps } from "@/features/admin/data/admin-runtime";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import { listAdminDeliveryQueue } from "@/features/entrega/data/admin-queue";
import { getManualAlertMinutes } from "@/features/entrega/data/settings";
import { getPool } from "@/lib/db/pool";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { getSession } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

function OrdersFallback() {
  return (
    <section
      aria-busy="true"
      aria-label="Cargando pedidos"
      className="space-y-4 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5"
    >
      <div className="h-6 w-56 animate-pulse rounded-lg bg-bg" />
      <div className="h-24 animate-pulse rounded-lg bg-bg" />
    </section>
  );
}

function EntregasFallback() {
  return (
    <section aria-busy="true" aria-label="Cargando entregas manuales" className="space-y-4 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5">
      <div className="h-6 w-56 animate-pulse rounded-lg bg-bg" />
      <div className="h-24 animate-pulse rounded-lg bg-bg" />
    </section>
  );
}

async function OrdersData() {
  const result = await listOrders(adminDeps());
  if (!result.ok) {
    return (
      <ConfigAlert tone="error">
        No se pudo cargar el listado de pedidos ({result.error.code}: {defaultTitleForCode(result.error.code)} · ref. {result.error.correlationId}).
      </ConfigAlert>
    );
  }
  return <AdminOrdersTable initial={result.data} />;
}

async function EntregasData() {
  const pool = getPool();
  const [rows, alertMinutes] = await Promise.all([
    listAdminDeliveryQueue(pool),
    getManualAlertMinutes(pool),
  ]);
  return (
    <AdminEntregasView
      rows={rows}
      alertMinutes={alertMinutes}
      asOfDateTime={new Date().toISOString()}
    />
  );
}

/**
 * `/admin/pedidos` (AC-ORD-1..3). Authz en servidor como defensa en profundidad
 * sobre el layout: sin sesión `/login`, rol no-admin `/`. La tabla de pedidos y
 * las entregas manuales integradas leen datos reales. La cola «Pagos por
 * confirmar» vive en `/admin/configuracion/pagos`.
 */
export default async function AdminPedidosPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  return (
    <div data-testid="admin-pedidos" className={ADMIN_PAGE_CLASS}>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Pedidos</h1>
        <p className="text-sm text-muted">
          Listado de pedidos con filtros y entregas manuales integradas.
        </p>
      </header>
      <Suspense fallback={<OrdersFallback />}>
        <OrdersData />
      </Suspense>
      <Suspense fallback={<EntregasFallback />}>
        <EntregasData />
      </Suspense>
    </div>
  );
}
