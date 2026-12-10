import { Suspense } from "react";
import { redirect } from "next/navigation";
import { listPendingQrPayments } from "@/features/admin/application/list-pending-qr-payments";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { AdminOrdersView } from "@/features/admin/components/admin-orders-view";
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

/**
 * `/admin/pedidos` (AC-ORD-17). Authz en servidor como defensa en profundidad sobre el
 * layout: sin sesión `/login`, rol no-admin `/`. La pestaña QR se carga con la lectura
 * real; la tabla de pedidos sigue siendo el mock de U5 y no se toca.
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
      <Suspense fallback={<OrdersFallback />}>
        <AdminOrdersView />
      </Suspense>
    </>
  );
}
