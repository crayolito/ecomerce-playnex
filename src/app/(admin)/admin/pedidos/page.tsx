import { Suspense } from "react";
import { redirect } from "next/navigation";
import { listOrders } from "@/features/admin/application/list-orders";
import { listPendingQrPayments } from "@/features/admin/application/list-pending-qr-payments";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { AdminOrdersTable } from "@/features/admin/components/admin-orders-table";
import { AdminPendingQrPanel } from "@/features/admin/components/admin-pending-qr-panel";
import { AdminEntregasView } from "@/features/admin/components/admin-entregas-view";
import { adminDeps } from "@/features/admin/data/admin-runtime";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import { listAdminDeliveryQueue } from "@/features/entrega/data/admin-queue";
import { getManualAlertMinutes } from "@/features/entrega/data/settings";
import { getPool } from "@/lib/db/pool";
import type { ActionErrorShape } from "@/lib/errors/action-error";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { getSession } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

function PendingQrFallback() {
  return (
    <section aria-busy="true" aria-label="Cargando pagos por confirmar" className="space-y-4 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5">
      <div className="h-6 w-48 animate-pulse rounded-lg bg-bg" />
      <div className="h-24 animate-pulse rounded-lg bg-bg" />
    </section>
  );
}

function OrdersFallback() {
  return (
    <div className={ADMIN_PAGE_CLASS} aria-busy="true">
      <div className="h-8 w-40 animate-pulse rounded-lg bg-surface" />
      <div className="h-64 animate-pulse rounded-xl bg-surface" />
    </div>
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

/** Código + título + correlación; sin stack, SQL ni internals. */
function PendingQrLoadError({ error }: { error: ActionErrorShape["error"] }) {
  return (
    <section aria-labelledby="pending-qr-error-title" className="space-y-4 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5">
      <h2 id="pending-qr-error-title" className="text-xl font-semibold tracking-tight text-text">Pagos por confirmar</h2>
      <ConfigAlert tone="error">
        No se pudieron cargar los pagos QR pendientes ({error.code}: {defaultTitleForCode(error.code)} · ref. {error.correlationId}).
      </ConfigAlert>
    </section>
  );
}

async function PendingQrData() {
  const result = await listPendingQrPayments(adminDeps());
  if (!result.ok) return <PendingQrLoadError error={result.error} />;
  return (
    <AdminPendingQrPanel
      initial={{ items: result.data.items, nextCursor: result.data.nextCursor }}
      count={result.data.total}
    />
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
 * `/admin/pedidos` (AC-ORD-1..3, AC-ORD-17). Authz en servidor como defensa en
 * profundidad sobre el layout: sin sesión `/login`, rol no-admin `/`. La tabla
 * de pedidos, la pestaña "Pagos por confirmar" y las entregas manuales integradas
 * leen datos reales.
 */
export default async function AdminPedidosPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  return (
    <div data-testid="admin-pedidos" className={ADMIN_PAGE_CLASS}>
      <Suspense fallback={<PendingQrFallback />}>
        <PendingQrData />
      </Suspense>
      <Suspense fallback={<OrdersFallback />}>
        <OrdersData />
      </Suspense>
      <Suspense fallback={<EntregasFallback />}>
        <EntregasData />
      </Suspense>
    </div>
  );
}
