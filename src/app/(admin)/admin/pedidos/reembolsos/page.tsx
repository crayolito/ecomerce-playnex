import { Suspense } from "react";
import { redirect } from "next/navigation";
import { listRefundQueue } from "@/features/admin/application/list-refund-queue";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { AdminRefundsView } from "@/features/admin/components/admin-refunds-view";
import { adminDeps } from "@/features/admin/data/admin-runtime";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import type { ActionErrorShape } from "@/lib/errors/action-error";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { getSession } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

function RefundsFallback() {
  return (
    <div className={ADMIN_PAGE_CLASS} aria-busy="true">
      <div className="h-8 w-48 animate-pulse rounded-lg bg-surface" />
      <div className="h-64 animate-pulse rounded-xl bg-surface" />
    </div>
  );
}

function RefundsLoadError({ error }: { error: ActionErrorShape["error"] }) {
  return (
    <div className="space-y-4">
      <ConfigAlert tone="error">
        No se pudo cargar la cola de reembolsos ({error.code}: {defaultTitleForCode(error.code)} · ref. {error.correlationId}).
      </ConfigAlert>
    </div>
  );
}

async function RefundsData() {
  const deps = adminDeps();
  const [requested, approved] = await Promise.all([
    listRefundQueue(deps, { status: "requested", limit: 50 }),
    listRefundQueue(deps, { status: "approved", limit: 50 }),
  ]);
  if (!requested.ok) return <RefundsLoadError error={requested.error} />;
  if (!approved.ok) return <RefundsLoadError error={approved.error} />;
  return <AdminRefundsView initialRequested={requested.data} initialApproved={approved.data} />;
}

/**
 * `/admin/pedidos/reembolsos` (AC-ORD-7..12). Authz en servidor como defensa en
 * profundidad sobre el layout; la decisión delega en Pagos vía las actions.
 */
export default async function AdminReembolsosPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  return (
    <Suspense fallback={<RefundsFallback />}>
      <RefundsData />
    </Suspense>
  );
}
