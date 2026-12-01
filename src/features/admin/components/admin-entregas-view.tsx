"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useCallback, useMemo, useState } from "react";
import { toast } from "@/components/toast";
import { CredentialFields } from "@/features/order-confirmation/components/credential-fields";
import { formatAccountDate } from "@/features/account/lib/format-account-date";
import { adminMocks } from "../../../../data/admin";
import type { AdminManualDeliveryRow } from "../../../../data/admin.types";
import {
  ADMIN_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_LINK_CLASS,
  ADMIN_PAGE_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import {
  canMarkDelivered,
  draftToCredentialFields,
  EMPTY_CREDENTIAL_DRAFT,
  filterPendingManualDeliveries,
  formatHoursWaiting,
  hoursWaiting,
  isWaitOverThreshold,
  type ManualCredentialDraft,
} from "../lib/manual-delivery";
import { AdminDrawer } from "./admin-drawer";
import { DataTable } from "./data-table";

export function AdminEntregasView() {
  const asOfDateTime = adminMocks.dashboard.asOfDateTime;
  const [rows, setRows] = useState<AdminManualDeliveryRow[]>(() => [
    ...adminMocks.manualDeliveries,
  ]);
  const [selected, setSelected] = useState<AdminManualDeliveryRow | null>(
    null,
  );
  const [draft, setDraft] = useState<ManualCredentialDraft>(
    EMPTY_CREDENTIAL_DRAFT,
  );

  const pending = useMemo(
    () => filterPendingManualDeliveries(rows),
    [rows],
  );

  const openDeliver = useCallback((row: AdminManualDeliveryRow) => {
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
    setRows((prev) =>
      prev.map((row) =>
        row.id === selected.id ? { ...row, estado: "entregado" } : row,
      ),
    );
    toast.success(`Credenciales enviadas a ${selected.clienteEmail}`);
    closeDrawer();
  }, [selected, draft, closeDrawer]);

  const columns = useMemo<ColumnDef<AdminManualDeliveryRow, unknown>[]>(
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
          const over = isWaitOverThreshold(hours);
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
        cell: ({ row }) => (
          <button
            type="button"
            className={ADMIN_LINK_CLASS}
            onClick={(e) => {
              e.stopPropagation();
              openDeliver(row.original);
            }}
          >
            Entregar
          </button>
        ),
      },
    ],
    [asOfDateTime, openDeliver],
  );

  return (
    <main data-testid="admin-entregas" className={ADMIN_PAGE_CLASS}>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Entregas manuales
        </h1>
        <p className="text-sm text-muted">
          Cola de ítems con entrega manual pendientes. Más de 12 h en rojo.
        </p>
      </header>

      <DataTable
        data={pending}
        columns={columns}
        getRowId={(row) => row.id}
        onRowClick={openDeliver}
        empty={{
          title: "Sin entregas pendientes",
          body: "No hay ítems manuales esperando credenciales.",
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
    </main>
  );
}
