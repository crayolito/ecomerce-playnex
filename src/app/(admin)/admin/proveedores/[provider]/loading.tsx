import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";

/**
 * Estado de carga de la ficha del proveedor (AC-PAN-4): skeleton con `aria-busy`
 * y texto para lectores de pantalla, sin saltos de foco.
 */
export default function LoadingProviderDetail() {
  return (
    <div className={ADMIN_PAGE_CLASS} aria-busy="true" aria-live="polite" data-testid="provider-detail-loading">
      <span className="sr-only">Cargando el proveedor…</span>
      <div className="h-8 w-56 animate-pulse rounded-lg bg-surface" />
      <div className="h-4 w-80 animate-pulse rounded bg-surface" />
      <div className="h-12 w-full animate-pulse rounded-xl bg-surface" />
      <div className="h-64 w-full animate-pulse rounded-xl bg-surface" />
    </div>
  );
}
