"use client";

import type { ContentPageHistoryDTO } from "../lib/content-page-types";
import { ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";

const ROW_BTN_CLASS =
  "inline-flex min-h-9 items-center justify-center rounded-md border border-surface bg-bg px-2.5 text-xs font-medium text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-50";

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("es-BO", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}

type AdminContentPageHistoryProps = {
  history: ContentPageHistoryDTO;
  loading: boolean;
  onPage: (page: number) => void;
  onView: (version: number) => void;
  onRequestRestore: (version: number) => void;
};

/** Historial de snapshots publicados (20/p) sin HTML: Ver / Restaurar. */
export function AdminContentPageHistory({
  history,
  loading,
  onPage,
  onView,
  onRequestRestore,
}: AdminContentPageHistoryProps) {
  const totalPages = Math.max(1, Math.ceil(history.total / history.pageSize));
  return (
    <section
      aria-label="Historial de versiones"
      className="flex flex-col gap-3 rounded-xl border border-surface bg-surface/40 p-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-text">Historial</h2>
        <p className="text-xs text-muted tabular-nums">
          {history.total} versión(es) publicada(s) · página {history.page} de {totalPages}
        </p>
      </div>
      {history.items.length === 0 ? (
        <p className="text-sm text-muted">Todavía no hay versiones publicadas.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {history.items.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-surface bg-bg px-3 py-2"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-medium text-text">
                  v{item.version} · {item.title}
                  {item.restoredFromVersion !== null ? (
                    <span className="ml-2 rounded-full bg-surface px-2 py-0.5 text-xs text-muted">
                      restaurada de v{item.restoredFromVersion}
                    </span>
                  ) : null}
                </p>
                <p className="text-xs text-muted tabular-nums">
                  {item.bytes} bytes · {formatDate(item.createdAt)}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  className={ROW_BTN_CLASS}
                  disabled={loading}
                  onClick={() => onView(item.version)}
                  aria-label={`Ver versión ${item.version}`}
                >
                  Ver
                </button>
                <button
                  type="button"
                  className={ROW_BTN_CLASS}
                  disabled={loading}
                  onClick={() => onRequestRestore(item.version)}
                  aria-label={`Restaurar versión ${item.version}`}
                >
                  Restaurar
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          className={ADMIN_SECONDARY_CTA_CLASS}
          disabled={loading || history.page <= 1}
          onClick={() => onPage(history.page - 1)}
        >
          Anterior
        </button>
        <button
          type="button"
          className={ADMIN_SECONDARY_CTA_CLASS}
          disabled={loading || history.page >= totalPages}
          onClick={() => onPage(history.page + 1)}
        >
          Siguiente
        </button>
      </div>
    </section>
  );
}
