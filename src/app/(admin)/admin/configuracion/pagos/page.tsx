import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getPaymentConfigView, type PaymentConfigView } from "@/features/admin/application/get-payment-config-view";
import { listPaymentQrVersions } from "@/features/admin/application/list-payment-qr-versions";
import { listPendingQrPayments } from "@/features/admin/application/list-pending-qr-payments";
import type { PaymentQrHistoryPage } from "@/features/admin/lib/payment-config-ui";
import { AdminPaymentConfigView } from "@/features/admin/components/admin-payment-config-view";
import { AdminPendingQrPanel } from "@/features/admin/components/admin-pending-qr-panel";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { adminDeps } from "@/features/admin/data/admin-runtime";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import { getPool } from "@/lib/db/pool";
import type { ActionErrorShape } from "@/lib/errors/action-error";
import { PAYMENT_CONFIG_UNAVAILABLE, defaultTitleForCode } from "@/lib/errors/codes";
import { BusinessError } from "@/lib/errors/problem";
import { getSession, getSessionContext } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

function PendingQrFallback() {
  return (
    <section aria-busy="true" aria-label="Cargando pagos por confirmar" className="space-y-4 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5">
      <div className="h-6 w-48 animate-pulse rounded-lg bg-bg" />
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

export default async function AdminPagosPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  let config: PaymentConfigView;
  try {
    config = await getPaymentConfigView({ db: getPool(), env: process.env });
  } catch {
    const error = new BusinessError(PAYMENT_CONFIG_UNAVAILABLE);
    console.error("payment config view failed", { correlationId: error.correlationId });
    return (
      <main data-testid="admin-payment-config-error" className={ADMIN_PAGE_CLASS}>
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Configuración de pagos
        </h1>
        <ConfigAlert tone="error">
          No se pudo cargar la configuración de pagos ({error.code}: {defaultTitleForCode(error.code)} · ref. {error.correlationId}).
        </ConfigAlert>
      </main>
    );
  }

  const history = await listPaymentQrVersions(
    { methodCode: "binance_pay" },
    {
      getSessionContext,
      getIp: async () => (await headers()).get("x-forwarded-for"),
      pool: getPool(),
    },
  );
  const initialHistory: PaymentQrHistoryPage | null = history.ok
    ? { items: history.data.items, nextCursor: history.data.nextCursor }
    : null;

  return (
    <AdminPaymentConfigView
      config={config}
      initialHistory={initialHistory}
      pendingQr={
        <Suspense fallback={<PendingQrFallback />}>
          <PendingQrData />
        </Suspense>
      }
    />
  );
}
