"use client";

import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";

/**
 * Error inesperado de la ficha (AC-PAN-3): mensaje en español y el `digest` de
 * Next como única referencia técnica; el stack queda en el servidor.
 */
export default function ProviderDetailError({ error }: { error: Error & { digest?: string } }) {
  return (
    <main data-testid="provider-detail-error" className={ADMIN_PAGE_CLASS}>
      <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Proveedor</h1>
      <p
        role="alert"
        className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2.5 text-sm leading-relaxed text-danger"
      >
        No se pudo cargar el proveedor. Probá de nuevo en unos minutos
        {error.digest ? ` (ref. ${error.digest})` : ""}.
      </p>
    </main>
  );
}
