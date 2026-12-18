"use client";

import { ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";
import {
  THEME_CHANGE_KIND_LABELS,
  type AdminThemeVersionRecord,
} from "./admin-theme-data";

type AdminThemeHistoryProps = {
  versions: readonly AdminThemeVersionRecord[];
  currentVersion: number;
  pending: boolean;
  onRequestRestore: (version: number) => void;
};

function formatVersionDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("es-BO", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

export function AdminThemeHistory({
  versions,
  currentVersion,
  pending,
  onRequestRestore,
}: AdminThemeHistoryProps) {
  return (
    <section aria-label="Historial de versiones del tema" className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold tracking-tight text-text">
        Historial de versiones
      </h2>
      <div className="overflow-x-auto rounded-xl bg-surface shadow-elevate-sm">
        <table className="w-full min-w-[640px] border-collapse text-left text-sm">
          <caption className="sr-only">
            Últimas 50 versiones del tema con autor, fecha y cambio
          </caption>
          <thead className="border-b border-surface bg-bg/40 text-xs uppercase tracking-wide text-muted">
            <tr>
              <th scope="col" className="px-3 py-2">Versión</th>
              <th scope="col" className="px-3 py-2">Cambio</th>
              <th scope="col" className="px-3 py-2">Autor</th>
              <th scope="col" className="px-3 py-2">Fecha</th>
              <th scope="col" className="px-3 py-2">Restaurada de</th>
              <th scope="col" className="px-3 py-2">Acción</th>
            </tr>
          </thead>
          <tbody>
            {versions.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-4 text-sm text-muted">
                  Todavía no hay versiones publicadas.
                </td>
              </tr>
            ) : (
              versions.map((version) => {
                const isCurrent = version.version === currentVersion;
                return (
                  <tr key={version.version} className="border-b border-surface/80 last:border-0 align-top">
                    <td className="px-3 py-2 font-medium tabular-nums">v{version.version}</td>
                    <td className="px-3 py-2">
                      {THEME_CHANGE_KIND_LABELS[version.changeKind]}
                    </td>
                    <td className="px-3 py-2">{version.actor?.fullName ?? "—"}</td>
                    <td className="px-3 py-2 tabular-nums">
                      {formatVersionDate(version.createdAt)}
                    </td>
                    <td className="px-3 py-2 tabular-nums">
                      {version.restoredFromVersion !== null
                        ? `v${version.restoredFromVersion}`
                        : "—"}
                    </td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        className={`${ADMIN_SECONDARY_CTA_CLASS} px-3 py-1.5`}
                        disabled={pending || isCurrent}
                        aria-label={`Restaurar versión v${version.version}`}
                        onClick={() => onRequestRestore(version.version)}
                      >
                        {isCurrent ? "Vigente" : "Restaurar"}
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
