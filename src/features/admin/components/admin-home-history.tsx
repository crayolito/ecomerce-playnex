"use client";

import Link from "next/link";
import { useState } from "react";
import type { HomeEditorVersion } from "../data/home-read";
import { ADMIN_LINK_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";

type AdminHomeHistoryProps = {
  versions: readonly HomeEditorVersion[];
  pending: boolean;
  onRestore: (version: number) => void;
};

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("es-BO", { dateStyle: "short", timeStyle: "short" });
}

export function AdminHomeHistory({
  versions,
  pending,
  onRestore,
}: AdminHomeHistoryProps) {
  const [confirming, setConfirming] = useState<number | null>(null);

  return (
    <section aria-label="Historial de versiones del home" data-testid="admin-home-history" className="flex flex-col gap-3">
      <h3 className="text-base font-semibold text-text">Historial de versiones</h3>
      <div className="overflow-x-auto rounded-xl border border-surface">
        <table className="w-full min-w-[720px] border-collapse text-left text-sm">
          <thead className="bg-surface text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-3 py-2">Versión</th>
              <th className="px-3 py-2">Estado</th>
              <th className="px-3 py-2">Autor</th>
              <th className="px-3 py-2">Fecha</th>
              <th className="px-3 py-2">Cambio</th>
              <th className="px-3 py-2">Restaurada de</th>
              <th className="px-3 py-2">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {versions.map((version) => (
              <tr key={version.id} className="border-t border-surface align-top">
                <td className="px-3 py-2 font-medium tabular-nums">v{version.version}</td>
                <td className="px-3 py-2">{version.status}</td>
                <td className="px-3 py-2">
                  {version.createdBy?.name ?? version.createdBy?.email ?? "—"}
                </td>
                <td className="px-3 py-2 tabular-nums">{formatDate(version.createdAt)}</td>
                <td className="px-3 py-2">
                  {version.changeKind}
                  {version.status === "draft" ? ` · rev. ${version.revision}` : ""}
                </td>
                <td className="px-3 py-2 tabular-nums">
                  {version.restoredFromVersion ? `v${version.restoredFromVersion}` : "—"}
                </td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/admin/home/preview?version=${version.version}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={ADMIN_LINK_CLASS}
                    >
                      Ver v{version.version}
                    </Link>
                    {confirming === version.version ? (
                      <>
                        <button
                          type="button"
                          className={ADMIN_SECONDARY_CTA_CLASS}
                          disabled={pending}
                          onClick={() => {
                            setConfirming(null);
                            onRestore(version.version);
                          }}
                        >
                          Confirmar restaurar v{version.version}
                        </button>
                        <button
                          type="button"
                          className={ADMIN_SECONDARY_CTA_CLASS}
                          onClick={() => setConfirming(null)}
                        >
                          Cancelar
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className={ADMIN_SECONDARY_CTA_CLASS}
                        disabled={pending}
                        onClick={() => setConfirming(version.version)}
                      >
                        Restaurar v{version.version}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {versions.length === 0 ? (
        <p className="text-sm text-muted">Todavía no hay versiones guardadas.</p>
      ) : null}
    </section>
  );
}
