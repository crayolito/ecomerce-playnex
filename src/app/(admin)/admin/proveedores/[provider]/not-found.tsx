import Link from "next/link";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";

/**
 * AC-PAN-1, AC-SEG-2 — proveedor inexistente: 404 propia en español, dentro
 * del shell del admin y con una salida clara. No distingue "no existe" de
 * "sin permiso": el servidor ya decidió authz antes de llegar acá.
 */
export default function ProviderNotFound() {
  return (
    <main data-testid="provider-not-found" className={ADMIN_PAGE_CLASS}>
      <header className="space-y-1">
        <p className="text-xs font-medium uppercase tracking-wide text-muted">Error 404</p>
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Proveedor no encontrado
        </h1>
        <p className="text-sm text-muted">
          La cuenta de proveedor no existe o no está habilitada en el panel.
        </p>
      </header>
      <Link
        href="/admin/proveedores"
        className="w-fit rounded-lg border border-surface px-3 py-1.5 text-sm text-text hover:bg-surface"
      >
        Volver a proveedores
      </Link>
    </main>
  );
}
