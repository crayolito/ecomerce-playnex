import { Suspense } from "react";
import { redirect } from "next/navigation";
import { DEFAULT_DASHBOARD_DAYS } from "@/features/admin/application/get-dashboard-metrics";
import { getDashboardMetrics } from "@/features/admin/application/get-dashboard-metrics";
import { AdminDashboardView } from "@/features/admin/components/admin-dashboard-view";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { adminDeps } from "@/features/admin/data/admin-runtime";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import type { ActionErrorShape } from "@/lib/errors/action-error";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { getSession } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

const DEFAULT_DAYS = DEFAULT_DASHBOARD_DAYS;
const DAYS_PATTERN = /^\d{1,3}$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

type AdminHomePageProps = {
  searchParams: Promise<{ days?: string | string[]; from?: string | string[]; to?: string | string[] }>;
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

type WindowInput = { days: number; from?: string; to?: string };

/**
 * Ventana del dashboard: `?from=`/`?to=` (rango personalizado, ambos presentes y
 * con forma ISO) gana sobre `?days`; si falta o está mal formado cae a días.
 */
function parseWindow(params: {
  days?: string | string[];
  from?: string | string[];
  to?: string | string[];
}): WindowInput {
  const from = single(params.from);
  const to = single(params.to);
  if (from && to && ISO_DATE_PATTERN.test(from) && ISO_DATE_PATTERN.test(to)) {
    return { days: DEFAULT_DAYS, from, to };
  }
  return { days: parseDays(params.days) };
}

function AdminFallback() {
  return (
    <div className={ADMIN_PAGE_CLASS} aria-busy="true">
      <div className="h-8 w-48 animate-pulse rounded-lg bg-surface" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-28 animate-pulse rounded-xl bg-surface" />
        ))}
      </div>
    </div>
  );
}

/** Código + título + correlación; sin stack ni SQL. */
function DashboardLoadError({ error }: { error: ActionErrorShape["error"] }) {
  return (
    <main data-testid="admin-dashboard" className={ADMIN_PAGE_CLASS}>
      <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Dashboard</h1>
      <ConfigAlert tone="error">
        No se pudo cargar el dashboard ({error.code}: {defaultTitleForCode(error.code)} · ref. {error.correlationId}).
      </ConfigAlert>
    </main>
  );
}

async function DashboardData({ windowInput }: { windowInput: WindowInput }) {
  const result = await getDashboardMetrics(adminDeps(), windowInput);
  if (!result.ok) return <DashboardLoadError error={result.error} />;
  return <AdminDashboardView data={result.data} />;
}

/**
 * `/admin` (AC-DASH-1..8). Authz en servidor (defensa en profundidad sobre el
 * layout); el cálculo y la ventana viven en `getDashboardMetrics` (`no-store`).
 */
export default async function AdminHomePage({ searchParams }: AdminHomePageProps) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  const windowInput = parseWindow(await searchParams);

  return (
    <Suspense fallback={<AdminFallback />}>
      <DashboardData windowInput={windowInput} />
    </Suspense>
  );
}
