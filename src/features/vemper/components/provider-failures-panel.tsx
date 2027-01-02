import type { AdminProviderFailure } from "../data/admin-failures";
import type { ProviderSyncRun } from "../data/provider-sync-runs";
import { formatDateTime } from "./admin-provider-card";

const TRIGGER_LABEL: Record<string, string> = {
  manual: "Manual",
  cron: "Cron",
  webhook: "Webhook",
  startup: "Inicio",
};

/**
 * S2 — pestaña de fallos del proveedor: fallos de producto (encargos
 * fallidos/requires_action) y corridas de sincronización fallidas, siempre
 * acotados a ESTE proveedor.
 */
export function ProviderFailuresPanel({
  providerName,
  failures,
  syncFailures,
}: {
  providerName: string;
  failures: AdminProviderFailure[];
  syncFailures: ProviderSyncRun[];
}) {
  return (
    <div className="flex flex-col gap-5" data-testid="provider-failures-panel">
      <section className="space-y-3" aria-labelledby="provider-failures-product-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-1">
            <h2 id="provider-failures-product-heading" className="text-base font-semibold text-text">
              Fallos de producto de {providerName}
            </h2>
            <p className="text-xs text-muted">
              Encargos fallidos o que requieren acción de este proveedor. El detalle y el enlace al pedido
              quedan acá mismo; no se mezclan con otros proveedores.
            </p>
          </div>
          <span className="rounded-full border border-surface px-3 py-1 text-xs tabular-nums text-muted">
            {failures.length} fallo{failures.length === 1 ? "" : "s"}
          </span>
        </div>
        {failures.length === 0 ? (
          <p className="rounded-xl border border-surface bg-bg p-5 text-sm text-muted">
            Sin fallos de producto pendientes para este proveedor.
          </p>
        ) : (
          <ul className="flex flex-col gap-3" data-testid="provider-product-failures-list">
            {failures.map((failure) => (
              <li
                key={failure.id}
                className="rounded-xl border border-surface bg-surface p-4 shadow-elevate-sm"
                data-testid={`provider-failure-${failure.id}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium text-text">
                      Pedido {failure.orderPublicCode ?? "sin código"}
                    </p>
                    <p className="text-xs text-muted">
                      Actualizado {formatDateTime(failure.updatedAt)} · reintentos: {failure.retryCount}
                    </p>
                  </div>
                  <span className="inline-flex rounded-full border border-danger/40 bg-danger/10 px-2.5 py-0.5 text-xs font-medium text-danger">
                    {failure.status === "requires_action" ? "Requiere acción" : "Falló"}
                  </span>
                </div>
                {failure.lastError ? (
                  <p className="mt-2 break-words text-sm text-text">{failure.lastError}</p>
                ) : (
                  <p className="mt-2 text-sm text-muted">Sin detalle de error registrado.</p>
                )}
                {failure.orderId ? (
                  <a
                    href={`/admin/pedidos?orderId=${encodeURIComponent(failure.orderId)}`}
                    className="mt-3 inline-flex min-h-9 items-center justify-center rounded-lg border border-surface bg-bg px-3 py-1.5 text-xs font-medium text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                  >
                    Ver pedido
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="provider-failures-sync-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-1">
            <h2 id="provider-failures-sync-heading" className="text-base font-semibold text-text">
              Fallos de sincronización de {providerName}
            </h2>
            <p className="text-xs text-muted">
              Corridas de sync del catálogo con error, solo las de este proveedor.
            </p>
          </div>
          <span className="rounded-full border border-surface px-3 py-1 text-xs tabular-nums text-muted">
            {syncFailures.length} corrida{syncFailures.length === 1 ? "" : "s"}
          </span>
        </div>
        {syncFailures.length === 0 ? (
          <p className="rounded-xl border border-surface bg-bg p-5 text-sm text-muted">
            Sin fallos de sincronización para este proveedor.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl bg-surface shadow-elevate-sm">
            <table className="w-full min-w-[44rem] border-collapse text-sm" data-testid="provider-sync-failures-table">
              <caption className="sr-only">Corridas de sincronización fallidas de {providerName}</caption>
              <thead className="border-b border-surface bg-bg/40 text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Inicio</th>
                  <th scope="col" className="px-4 py-3 font-medium">Disparador</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Vistos</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Cambios</th>
                  <th scope="col" className="px-4 py-3 font-medium">Error</th>
                </tr>
              </thead>
              <tbody>
                {syncFailures.map((run) => (
                  <tr key={run.id} className="border-b border-surface/80 align-top last:border-0">
                    <td className="px-4 py-3 text-text">{formatDateTime(run.startedAt)}</td>
                    <td className="px-4 py-3 text-text">{TRIGGER_LABEL[run.trigger] ?? run.trigger}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-text">{run.itemsSeen}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-text">{run.itemsChanged}</td>
                    <td className="px-4 py-3 break-words text-danger">{run.error ?? "Error sin detalle"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
