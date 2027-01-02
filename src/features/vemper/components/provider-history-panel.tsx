import Link from "next/link";
import type { ProviderDetailView as View } from "../application/admin-provider-detail";
import { formatDateTime } from "./admin-provider-card";

/**
 * AC-PAN-2 — historial de corridas del proveedor: hora, disparador, resultado,
 * ítems vistos/cambiados y el error redactado (nunca el body del proveedor).
 */
export function ProviderHistoryPanel({ view }: { view: View }) {
  return (
    <section className="flex flex-col gap-2 rounded-xl border border-surface bg-bg p-4 sm:p-5">
      <h2 className="text-lg font-semibold text-text">Historial de sync</h2>
      <p className="text-xs text-muted">
        Últimas {view.runs.length} corridas (programadas y manuales). Los fallos solo de este proveedor viven en{" "}
        <Link
          className="underline-offset-2 hover:underline"
          href={`/admin/proveedores/${encodeURIComponent(view.account.provider)}?tab=fallos`}
        >
          su pestaña de Fallos
        </Link>
        .
      </p>
      {view.runs.length === 0 ? (
        <p className="text-sm text-muted">Sin corridas registradas.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-surface">
          <table className="w-full min-w-2xl border-collapse text-sm" data-testid="provider-history-table">
            <caption className="sr-only">Historial de sincronizaciones de {view.account.displayName}</caption>
            <thead className="border-b border-surface bg-bg/40 text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th scope="col" className="p-2">Inicio</th>
                <th scope="col" className="p-2">Disparador</th>
                <th scope="col" className="p-2">Estado</th>
                <th scope="col" className="p-2">Vistos</th>
                <th scope="col" className="p-2">Cambios</th>
                <th scope="col" className="p-2">Detalle</th>
              </tr>
            </thead>
            <tbody>
              {view.runs.map((run) => (
                <tr key={run.id} className="border-b border-surface/80 last:border-0 align-top">
                  <td className="p-2 tabular-nums text-text">{formatDateTime(run.startedAt)}</td>
                  <td className="p-2 text-muted">{run.trigger === "manual" ? "Manual" : "Programada"}</td>
                  <td className="p-2">
                    <span
                      className={
                        run.status === "ok"
                          ? "text-success"
                          : run.status === "failed"
                            ? "text-danger"
                            : "text-action-text"
                      }
                    >
                      {run.status === "ok" ? "OK" : run.status === "failed" ? "Falló" : "En curso"}
                    </span>
                  </td>
                  <td className="p-2 tabular-nums text-text">{run.itemsSeen ?? "—"}</td>
                  <td className="p-2 tabular-nums text-text">{run.itemsChanged ?? "—"}</td>
                  <td className="p-2 text-xs text-muted">{run.error ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
