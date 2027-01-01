import { Suspense } from "react";
import { redirect } from "next/navigation";
import { DEFAULT_DASHBOARD_DAYS } from "@/features/admin/application/get-dashboard-metrics";
import { getPaymentsDashboard } from "@/features/admin/application/get-payments-dashboard";
import { AdminPaymentsDashboardView } from "@/features/admin/components/admin-payments-dashboard-view";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { adminDeps } from "@/features/admin/data/admin-runtime";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import type { ActionErrorShape } from "@/lib/errors/action-error";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { getSession } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

const DEFAULT_DAYS = DEFAULT_DASHBOARD_DAYS;
const DAYS_PATTERN = /^\d{1,3}$/;
const PAGE_PATTERN = /^\d{1,6}$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

type AdminPaymentsPageProps = {
  searchParams: Promise<{
    days?: string | string[];
    from?: string | string[];
    to?: string | string[];
    page?: string | string[];
  }>;
};

function single(raw: string | string[] | undefined): string | undefined {
  return Array.isArray(raw) ? raw[0] : raw;
}

/** `?days` inválido o fuera de 1..365 ⇒ ventana por defecto, nunca rompe el render. */
function parseDays(raw: string | string[] | undefined): number {
  const value = single(raw);
  if (!value || !DAYS_PATTERN.test(value)) return DEFAULT_DAYS;
  const days = Number(value);
  return days >= 1 && days <= 365 ? days : DEFAULT_DAYS;
}

/** `?page` inválido o fuera de 1..100000 ⇒ página 1. */
function parsePage(raw: string | string[] | undefined): number {
  const value = single(raw);
  if (!value || !PAGE_PATTERN.test(value)) return 1;
  const page = Number(value);
  return page >= 1 && page <= 100_000 ? page : 1;
}

type WindowInput = { days: number; from?: string; to?: string; page: number };

/**
 * Ventana del apartado Pagos: `?from=`/`?to=` (rango personalizado, ambos
 * presentes y con forma ISO) gana sobre `?days`; si falta o está mal formado
 * cae a días. `page` no altera la ventana.
 */
function parseWindow(params: {
  days?: string | string[];
  from?: string | string[];
  to?: string | string[];
  page?: string | string[];
}): WindowInput {
  const page = parsePage(params.page);
  const from = single(params.from);
  const to = single(params.to);
  if (from && to && ISO_DATE_PATTERN.test(from) && ISO_DATE_PATTERN.test(to)) {
    return { days: DEFAULT_DAYS, from, to, page };
  }
  return { days: parseDays(params.days), page };
}

function PaymentsFallback() {
  return (
    <div className={ADMIN_PAGE_CLASS} aria-busy="true">
      <div className="h-8 w-48 animate-pulse rounded-lg bg-surface" />
      <div className="h-40 animate-pulse rounded-xl bg-surface" />
      <div className="h-64 animate-pulse rounded-xl bg-surface" />
    </div>
  );
}

/** Código + título + correlación; sin stack ni SQL. */
function PaymentsLoadError({ error }: { error: ActionErrorShape["error"] }) {
  return (
    <main data-testid="admin-pagos" className={ADMIN_PAGE_CLASS}>
      <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
        Pagos
      </h1>
      <ConfigAlert tone="error">
        No se pudieron cargar los pagos ({error.code}:{" "}
        {defaultTitleForCode(error.code)} · ref. {error.correlationId}).
      </ConfigAlert>
    </main>
  );
}

async function PaymentsData({ windowInput }: { windowInput: WindowInput }) {
  const result = await getPaymentsDashboard(adminDeps(), windowInput);
  if (!result.ok) return <PaymentsLoadError error={result.error} />;
  return <AdminPaymentsDashboardView data={result.data} />;
}

/**
 * `/admin/pagos`: authz en servidor (defensa en profundidad sobre el layout);
 * el cálculo y la ventana viven en `getPaymentsDashboard` (`no-store`).
 */
export default async function AdminPaymentsPage({
  searchParams,
}: AdminPaymentsPageProps) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  const windowInput = parseWindow(await searchParams);

  return (
    <Suspense fallback={<PaymentsFallback />}>
      <PaymentsData windowInput={windowInput} />
    </Suspense>
  );
}
