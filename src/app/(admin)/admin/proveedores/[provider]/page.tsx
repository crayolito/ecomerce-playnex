import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import {
  getProviderDetail,
  normalizeProviderFilters,
} from "@/features/vemper/application/admin-provider-detail";
import { ProviderDetailView } from "@/features/vemper/components/provider-detail-view";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { adminDeps } from "@/features/admin/data/admin-runtime";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import { PROVIDER_ACCOUNT_NOT_FOUND } from "@/lib/errors/codes";
import { getSession } from "@/lib/session/get-session";

type ProviderPageProps = {
  params: Promise<{ provider: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/**
 * `/admin/proveedores/[provider]` (AC-PAN-1..4, AC-SEG-1).
 *
 * `params` y `searchParams` se resuelven dentro del Suspense que exige
 * `cacheComponents` (ninguna lectura de cookies/URL fuera de él): authz en
 * servidor, proveedor desconocido ⇒ 404 genérica y filtros normalizados antes
 * de tocar SQL.
 */
export default function AdminProviderDetailPage({ params, searchParams }: ProviderPageProps) {
  return (
    <Suspense fallback={<ProviderDetailFallback />}>
      <ProviderDetailContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function ProviderDetailContent({ params, searchParams }: ProviderPageProps) {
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
        <ConfigAlert tone="error">
          No se pudo cargar el proveedor (ref. {detail.error.correlationId}).
        </ConfigAlert>
      </main>
    );
  }

  return <ProviderDetailView view={detail.data} />;
}

function ProviderDetailFallback() {
  return (
    <div className={ADMIN_PAGE_CLASS} aria-busy="true" aria-live="polite">
      <span className="sr-only">Cargando el proveedor…</span>
      <div className="h-8 w-48 animate-pulse rounded-lg bg-surface" />
      <div className="h-64 animate-pulse rounded-xl bg-surface" />
    </div>
  );
}
