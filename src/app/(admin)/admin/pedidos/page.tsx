import { Suspense } from "react";
import { redirect } from "next/navigation";
import { listOrders } from "@/features/admin/application/list-orders";
import { listLatePayments } from "@/features/admin/application/late-payments";
import { listPendingQrPayments } from "@/features/admin/application/list-pending-qr-payments";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { AdminLatePaymentsPanel } from "@/features/admin/components/admin-late-payments-panel";
import { AdminOrdersTable } from "@/features/admin/components/admin-orders-table";
import { AdminPendingQrPanel } from "@/features/admin/components/admin-pending-qr-panel";
import { adminDeps } from "@/features/admin/data/admin-runtime";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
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

function LatePaymentsFallback() {
  return (
    <section aria-busy="true" aria-label="Cargando pagos tardíos" className="space-y-4 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5">
      <div className="h-6 w-48 animate-pulse rounded-lg bg-bg" />
      <div className="h-24 animate-pulse rounded-lg bg-bg" />
    </section>
  );
}

function LatePaymentsLoadError({ error }: { error: ActionErrorShape["error"] }) {
  return (
    <section aria-labelledby="late-payments-error-title" className="space-y-4 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5">
      <h2 id="late-payments-error-title" className="text-xl font-semibold tracking-tight text-text">Pagos tardíos</h2>
      <ConfigAlert tone="error">
        No se pudieron cargar los pagos tardíos ({error.code}: {defaultTitleForCode(error.code)} · ref. {error.correlationId}).
      </ConfigAlert>
    </section>
  );
}

async function LatePaymentsData() {
  const result = await listLatePayments(adminDeps());
  if (!result.ok) return <LatePaymentsLoadError error={result.error} />;
  return (
    <AdminLatePaymentsPanel
      initial={{ items: result.data.items, nextCursor: result.data.nextCursor }}
      count={result.data.total}
    />
  );
}

async function OrdersData() {
  const result = await listOrders(adminDeps());
  if (!result.ok) {
    return (
      <div className={ADMIN_PAGE_CLASS}>
        <ConfigAlert tone="error">
          No se pudo cargar el listado de pedidos ({result.error.code}: {defaultTitleForCode(result.error.code)} · ref. {result.error.correlationId}).
        </ConfigAlert>
      </div>
    );
  }
  return <AdminOrdersTable initial={result.data} />;
}

/**
 * `/admin/pedidos` (AC-ORD-1..3, AC-ORD-17). Authz en servidor como defensa en
 * profundidad sobre el layout: sin sesión `/login`, rol no-admin `/`. La tabla
 * de pedidos y la pestaña "Pagos por confirmar" leen datos reales.
 */
export default async function AdminPedidosPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  return (
    <>
      <div data-testid="admin-pedidos" className={ADMIN_PAGE_CLASS}>
        <Suspense fallback={<PendingQrFallback />}>
          <PendingQrData />
        </Suspense>
      </div>
      <Suspense fallback={<LatePaymentsFallback />}>
        <LatePaymentsData />
      </Suspense>
      <Suspense fallback={<OrdersFallback />}>
        <OrdersData />
      </Suspense>
    </>
  );
}
