"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState, useTransition } from "react";
import { toast } from "@/components/toast";
import { CredentialFields } from "@/features/order-confirmation/components/credential-fields";
import { formatAccountDate } from "@/features/account/lib/format-account-date";
import { deliverManualItemAction } from "@/features/entrega/actions/deliver-manual-item";
import { releaseFailedItemStockAction } from "@/features/entrega/actions/release-failed-item-stock";
import { retryFailedItemAction } from "@/features/entrega/actions/retry-failed-item";
import type { AdminDeliveryQueueRow } from "@/features/entrega/data/admin-queue";
import {
  ADMIN_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_LINK_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import {
  canMarkDelivered,
  draftToCredentialFields,
  EMPTY_CREDENTIAL_DRAFT,
  formatHoursWaiting,
  hoursWaiting,
  isWaitOverThreshold,
  type ManualCredentialDraft,
} from "../lib/manual-delivery";
import { AdminDrawer } from "./admin-drawer";
import { DataTable } from "./data-table";

export function AdminEntregasView({
  rows: initialRows,
  alertMinutes,
  asOfDateTime,
  hideHeader = false,
}: {
  rows: AdminDeliveryQueueRow[];
  alertMinutes: number;
  asOfDateTime: string;
  hideHeader?: boolean;
}) {
  const router = useRouter();
  const [pendingAction, startTransition] = useTransition();
  const [rows, setRows] = useState<AdminDeliveryQueueRow[]>(() => initialRows);
  const [selected, setSelected] = useState<AdminDeliveryQueueRow | null>(
    null,
  );
  const [draft, setDraft] = useState<ManualCredentialDraft>(
    EMPTY_CREDENTIAL_DRAFT,
  );

  const pending = rows;

  const openDeliver = useCallback((row: AdminDeliveryQueueRow) => {
    setSelected(row);
    setDraft(EMPTY_CREDENTIAL_DRAFT);
  }, []);

  const closeDrawer = useCallback(() => {
    setSelected(null);
    setDraft(EMPTY_CREDENTIAL_DRAFT);
  }, []);

  const previewFields = useMemo(
    () => draftToCredentialFields(draft),
    [draft],
  );
  const canSubmit = canMarkDelivered(draft);

  const handleConfirm = useCallback(() => {
    if (!selected) return;
    if (!canMarkDelivered(draft)) {
      toast.error("Completá usuario o correo, contraseña y fecha de corte");
      return;
    }
    const fields = draftToCredentialFields(draft).map((field) => ({
      label: field.label,
      value: field.value,
    }));
    startTransition(async () => {
      const result = await deliverManualItemAction({
        itemId: selected.id,
        fields,
      });
      if (!result.ok) {
        toast.error(`No se pudo completar (${result.error.code})`);
        return;
      }
      setRows((prev) => prev.filter((row) => row.id !== selected.id));
      toast.success(`Credenciales enviadas a ${selected.clienteEmail}`);
      closeDrawer();
      router.refresh();
    });
  }, [selected, draft, closeDrawer, router]);

  const handleRetry = useCallback(
    (row: AdminDeliveryQueueRow) => {
      if (!window.confirm(`¿Reintentar la entrega de ${row.productoNombre}?`)) {
        return;
      }
      startTransition(async () => {
        const result = await retryFailedItemAction({ itemId: row.id });
        if (!result.ok) {
          toast.error(`No se pudo completar (${result.error.code})`);
          return;
        }
        setRows((prev) => prev.filter((item) => item.id !== row.id));
        toast.success("Reintento encolado");
        router.refresh();
      });
    },
    [router],
  );

  const handleRelease = useCallback(
    (row: AdminDeliveryQueueRow) => {
      const reason = window.prompt(
        `Motivo para liberar el stock de ${row.productoNombre} (obligatorio):`,
      );
      if (reason === null) return;
      startTransition(async () => {
        const result = await releaseFailedItemStockAction({
          itemId: row.id,
          reason,
        });
        if (!result.ok) {
          toast.error(`No se pudo completar (${result.error.code})`);
          return;
        }
        setRows((prev) => prev.filter((item) => item.id !== row.id));
        toast.success("Stock liberado con motivo registrado");
        router.refresh();
      });
    },
    [router],
  );

  const columns = useMemo<ColumnDef<AdminDeliveryQueueRow, unknown>[]>(
    () => [
      {
        id: "clienteEmail",
        accessorKey: "clienteEmail",
        header: "Cliente",
        meta: { card: "primary", label: "Cliente" },
        cell: ({ row }) => (
          <span className="font-medium">{row.original.clienteEmail}</span>
        ),
      },
      {
        id: "productoNombre",
        accessorKey: "productoNombre",
        header: "Producto",
        meta: { card: "secondary", label: "Producto" },
      },
      {
        id: "orderNumero",
        accessorKey: "orderNumero",
        header: "Pedido #",
        meta: { card: "secondary", label: "Pedido" },
        cell: ({ row }) => (
          <span className="tabular-nums">{row.original.orderNumero}</span>
        ),
      },
      {
        id: "purchasedAt",
        accessorKey: "purchasedAt",
        header: "Fecha de compra",
        meta: { card: "secondary", label: "Compra" },
        cell: ({ row }) =>
          formatAccountDate(row.original.purchasedAt.slice(0, 10)),
      },
      {
        id: "waitHours",
        accessorFn: (row) => hoursWaiting(row.purchasedAt, asOfDateTime),
        header: "Tiempo esperando",
        meta: { card: "secondary", label: "Espera" },
        cell: ({ getValue }) => {
          const hours = Number(getValue());
          const over = isWaitOverThreshold(hours, alertMinutes / 60);
          return (
            <span
              className={[
                "font-medium tabular-nums",
                over ? "text-danger" : "text-text",
              ].join(" ")}
            >
              {formatHoursWaiting(hours)}
            </span>
          );
        },
      },
      {
        id: "actions",
        enableSorting: false,
        header: "Acción",
        meta: { card: "secondary", label: "Acción" },
        cell: ({ row }) => {
          const item = row.original;
          if (item.fulfillmentStatus === "awaiting_manual") {
            return (
              <button
                type="button"
                className={ADMIN_LINK_CLASS}
                onClick={(e) => {
                  e.stopPropagation();
                  openDeliver(item);
                }}
              >
                Entregar
              </button>
            );
          }
          return (
            <div className="flex flex-wrap gap-2">
              {item.canRetry ? (
                <button
                  type="button"
                  disabled={pendingAction}
                  className={ADMIN_LINK_CLASS}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRetry(item);
                  }}
                >
                  Reintentar
                </button>
              ) : null}
              {item.canRelease ? (
                <button
                  type="button"
                  disabled={pendingAction}
                  className={ADMIN_LINK_CLASS}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRelease(item);
                  }}
                >
                  Liberar stock
                </button>
              ) : null}
              {!item.canRetry && !item.canRelease ? (
                <span className="text-xs text-muted">Sin acción automática</span>
              ) : null}
            </div>
          );
        },
      },
    ],
    [asOfDateTime, alertMinutes, openDeliver, handleRetry, handleRelease, pendingAction],
  );

  return (
    <section data-testid="admin-entregas" className="space-y-4 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5">
      {hideHeader ? null : (
        <header className="space-y-1">
          <h2 className="text-xl font-semibold tracking-tight text-text">
            Entregas manuales
          </h2>
          <p className="text-sm text-muted">
            Cola de entregas manuales y fallos de fulfillment. Más de{" "}
            {alertMinutes} min en rojo.
          </p>
        </header>
      )}

      <DataTable
        data={pending}
        columns={columns}
        getRowId={(row) => row.id}
        onRowClick={(row) => {
          if (row.fulfillmentStatus === "awaiting_manual") openDeliver(row);
        }}
        empty={{
          title: "Sin entregas pendientes",
          body: "No hay entregas manuales ni fallos de fulfillment por resolver.",
        }}
        globalFilterFn={(row, _id, q) => {
          const needle = q.toLowerCase();
          const r = row.original;
          return (
            r.clienteEmail.toLowerCase().includes(needle) ||
            r.productoNombre.toLowerCase().includes(needle) ||
            r.orderNumero.toLowerCase().includes(needle)
          );
        }}
        testId="admin-entregas-table"
      />

      <AdminDrawer
        open={selected != null}
        title={
          selected
            ? `Entregar · ${selected.orderNumero}`
            : "Entregar"
        }
        onClose={closeDrawer}
        testId="admin-entrega-drawer"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
            <button
              type="button"
              onClick={closeDrawer}
              className={`${ADMIN_SECONDARY_CTA_CLASS} w-full sm:w-auto`}
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={!canSubmit}
              className={`${ADMIN_CTA_CLASS} w-full sm:w-auto`}
            >
              Marcar como entregado y notificar al cliente
            </button>
          </div>
        }
      >
        {selected ? (
          <div className="space-y-5">
            <section className="space-y-2 rounded-xl border border-surface bg-bg p-3">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">
                Resumen
              </p>
              <p className="text-sm font-semibold text-text">
                {selected.productoNombre}
              </p>
              <p className="text-sm text-muted">{selected.clienteNombre}</p>
              <p className="text-sm text-muted">{selected.clienteEmail}</p>
            </section>

            <section className="space-y-3">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">
                Credenciales
              </p>
              <label className="block space-y-1.5">
                <span className="text-sm text-muted">Usuario</span>
                <input
                  className={ADMIN_INPUT_CLASS}
                  value={draft.usuario}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, usuario: e.target.value }))
                  }
                  autoComplete="off"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-sm text-muted">Correo</span>
                <input
                  type="email"
                  className={ADMIN_INPUT_CLASS}
                  value={draft.correo}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, correo: e.target.value }))
                  }
                  autoComplete="off"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-sm text-muted">Contraseña</span>
                <input
                  className={ADMIN_INPUT_CLASS}
                  value={draft.contrasena}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, contrasena: e.target.value }))
                  }
                  autoComplete="off"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-sm text-muted">Perfil (opcional)</span>
                <input
                  className={ADMIN_INPUT_CLASS}
                  value={draft.perfil}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, perfil: e.target.value }))
                  }
                  autoComplete="off"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-sm text-muted">Fecha de corte</span>
                <input
                  type="date"
                  className={ADMIN_INPUT_CLASS}
                  value={draft.fechaCorte}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, fechaCorte: e.target.value }))
                  }
                />
              </label>
              {!canSubmit ? (
                <p className="text-xs text-warning">
                  Obligatorio: usuario o correo, contraseña y fecha de corte.
                </p>
              ) : null}
            </section>

            {previewFields.length > 0 ? (
              <section className="space-y-2">
                <p className="text-xs font-medium uppercase tracking-wide text-muted">
                  Vista previa (cliente)
                </p>
                <CredentialFields
                  fields={previewFields}
                  showTitle
                  testId="admin-entrega-credentials-preview"
                />
              </section>
            ) : null}
          </div>
        ) : null}
      </AdminDrawer>
    </section>
  );
}
