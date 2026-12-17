"use client";

import { useState } from "react";
import { AlertModal } from "@/components/alert-modal";
import {
  StatusBadge,
  type StatusBadgeTone,
} from "@/features/account/components/status-badge";
import {
  BadgeCheckIcon,
  BadgeClockIcon,
  BadgeDotIcon,
} from "@/features/account/components/status-badge-icons";
import type { HomeEditorVersion } from "../data/home-read";
import { ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";
import {
  CHANGE_KIND_LABELS,
  VERSION_STATUS_LABELS,
  formatAdminDate,
} from "./admin-home-labels";
import { AdminEmptyIcon } from "./admin-nav-icons";

type AdminHomeHistoryProps = {
  versions: readonly HomeEditorVersion[];
  pending: boolean;
  onRestore: (version: number) => void;
};

function statusTone(status: string): StatusBadgeTone {
  if (status === "published") return "success";
  if (status === "draft") return "action";
  return "muted";
}

function statusIcon(status: string) {
  if (status === "published") return <BadgeCheckIcon />;
  if (status === "draft") return <BadgeClockIcon />;
  return <BadgeDotIcon />;
}

export function AdminHomeHistory({
  versions,
  pending,
  onRestore,
}: AdminHomeHistoryProps) {
  const [confirmVersion, setConfirmVersion] = useState<number | null>(null);

  return (
    <section
      aria-label="Historial de versiones del home"
      data-testid="admin-home-history"
      className="flex flex-col gap-3"
    >
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold text-text">Historial de versiones</h2>
        <p className="text-sm text-muted">
          Restaurar una versión crea un borrador nuevo; lo publicado no cambia hasta que publiques.
        </p>
      </div>

      {versions.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl bg-surface px-4 py-10 text-center shadow-elevate-sm">
          <AdminEmptyIcon className="h-8 w-8 text-muted" />
          <p className="text-sm font-medium text-text">Todavía no hay versiones guardadas.</p>
          <p className="max-w-sm text-sm text-muted">
            Cuando guardes un borrador o publiques un cambio, aparecerá acá.
          </p>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {versions.map((version) => (
            <li
              key={version.id}
              className="flex flex-col gap-3 rounded-xl bg-surface p-4 shadow-elevate-sm sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold tabular-nums text-text">
                    v{version.version}
                  </span>
                  <StatusBadge
                    label={VERSION_STATUS_LABELS[version.status] ?? version.status}
                    tone={statusTone(version.status)}
                    icon={statusIcon(version.status)}
                  />
                  {version.status === "draft" ? (
                    <span className="text-xs tabular-nums text-muted">
                      revisión {version.revision}
                    </span>
                  ) : null}
                  <span className="text-xs text-muted">
                    {CHANGE_KIND_LABELS[version.changeKind] ?? version.changeKind}
                  </span>
                  {version.restoredFromVersion ? (
                    <span className="text-xs tabular-nums text-muted">
                      restaurada de v{version.restoredFromVersion}
                    </span>
                  ) : null}
                </div>
                <p className="text-xs text-muted">
                  {version.createdBy?.name ?? version.createdBy?.email ?? "Sin autor"} ·{" "}
                  <span className="tabular-nums">{formatAdminDate(version.createdAt)}</span>
                </p>
              </div>
              <button
                type="button"
                className={`${ADMIN_SECONDARY_CTA_CLASS} shrink-0`}
                disabled={pending}
                onClick={() => setConfirmVersion(version.version)}
              >
                Restaurar v{version.version}
              </button>
            </li>
          ))}
        </ul>
      )}

      <AlertModal
        open={confirmVersion !== null}
        title={`Restaurar versión v${confirmVersion ?? ""}`}
        description={`Se copiará la versión ${confirmVersion ?? ""} al borrador actual. Lo publicado no cambia hasta que publiques.`}
        confirmLabel={`Confirmar restaurar v${confirmVersion ?? ""}`}
        onCancel={() => {
          if (!pending) setConfirmVersion(null);
        }}
        onConfirm={() => {
          if (confirmVersion === null) return;
          const version = confirmVersion;
          setConfirmVersion(null);
          onRestore(version);
        }}
      />
    </section>
  );
}
