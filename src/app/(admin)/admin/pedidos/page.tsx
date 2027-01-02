import { Suspense } from "react";
import { redirect } from "next/navigation";
import { listOrders } from "@/features/admin/application/list-orders";
import { listLatePayments } from "@/features/admin/application/late-payments";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { AdminLatePaymentsPanel } from "@/features/admin/components/admin-late-payments-panel";
import { AdminOrdersTable } from "@/features/admin/components/admin-orders-table";
import { adminDeps } from "@/features/admin/data/admin-runtime";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import {
  parseOrderIdParam,
  parseOrdersSearchParams,
  type RawOrdersSearchParams,
} from "@/features/admin/lib/orders-search-params";
import type { ActionErrorShape } from "@/lib/errors/action-error";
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

async function OrdersData({ searchParams }: { searchParams: Promise<RawOrdersSearchParams> }) {
  const raw = await searchParams;
  const initialFilters = parseOrdersSearchParams(raw);
  const initialOrderId = parseOrderIdParam(raw.orderId);
  const result = await listOrders(adminDeps(), initialFilters);
  if (!result.ok) {
    return (
      <ConfigAlert tone="error">
        No se pudo cargar el listado de pedidos ({result.error.code}: {defaultTitleForCode(result.error.code)} · ref. {result.error.correlationId}).
      </ConfigAlert>
    );
  }
  return (
    <AdminOrdersTable
      initial={result.data}
      initialFilters={initialFilters}
      initialOrderId={initialOrderId}
    />
  );
}

/**
 * `/admin/pedidos` (AC-ORD-1..3, AC-LP-12..14). Authz en servidor como defensa en
 * profundidad sobre el layout: sin sesión `/login`, rol no-admin `/`. Única lista
 * de pedidos con filtros, cola de entrega manual y fallos de fulfillment con
 * acciones directas; `/admin/entregas-manuales` redirige acá. La cola «Pagos por
 * confirmar» vive en `/admin/configuracion/pagos`; la cola «Pagos tardíos» se
 * monta acá en Suspense para no bloquear la tabla de pedidos.
 */
export default async function AdminPedidosPage({
  searchParams,
}: {
  searchParams: Promise<RawOrdersSearchParams>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  return (
    <div data-testid="admin-pedidos" className={ADMIN_PAGE_CLASS}>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Pedidos</h1>
        <p className="text-sm text-muted">
          Listado único de pedidos con filtros, entregas manuales y fallos de fulfillment.
        </p>
      </header>
      <Suspense fallback={<LatePaymentsFallback />}>
        <LatePaymentsData />
      </Suspense>
      <Suspense fallback={<OrdersFallback />}>
        <OrdersData searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
