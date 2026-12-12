import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import {
  getProviderDetail,
  normalizeProviderFilters,
} from "@/features/vemper/application/admin-provider-detail";
import { ProviderDetailView } from "@/features/vemper/components/provider-detail-view";
import { adminDeps } from "@/features/admin/data/admin-runtime";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import { PROVIDER_ACCOUNT_NOT_FOUND } from "@/lib/errors/codes";
import { getSession } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

type ProviderPageProps = {
  params: Promise<{ provider: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/**
 * `/admin/proveedores/[provider]` (AC-PAN-1..4, AC-SEG-1). Authz en servidor,
 * proveedor desconocido ⇒ 404 (no filtra existencia de cuentas), y los filtros
 * del query string se normalizan antes de llegar al SQL.
 */
export default async function AdminProviderDetailPage({ params, searchParams }: ProviderPageProps) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  const { provider } = await params;
  const filters = normalizeProviderFilters(await searchParams);

  const detail = await getProviderDetail(adminDeps(), provider, filters);
  if (!detail.ok) {
    if (detail.error.code === PROVIDER_ACCOUNT_NOT_FOUND) notFound();
    return (
      <main data-testid="admin-proveedor-detalle" className={ADMIN_PAGE_CLASS}>
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Proveedor</h1>
        <p className="rounded-lg border border-danger/40 px-3 py-2 text-sm text-danger">
          No se pudo cargar el proveedor (ref. {detail.error.correlationId}).
        </p>
      </main>
    );
  }

  return (
    <Suspense
      fallback={
        <div className={ADMIN_PAGE_CLASS} aria-busy="true" aria-live="polite">
          <div className="h-8 w-48 animate-pulse rounded-lg bg-surface" />
          <div className="h-64 animate-pulse rounded-xl bg-surface" />
        </div>
      }
    >
      <ProviderDetailView view={detail.data} />
    </Suspense>
  );
}
