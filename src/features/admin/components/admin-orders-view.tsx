"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useCallback, useMemo, useState } from "react";
import { AlertModal } from "@/components/alert-modal";
import { toast } from "@/components/toast";
import { formatAccountDate } from "@/features/account/lib/format-account-date";
import { formatVariantPrice } from "@/features/product-detail/lib/format-variant-price";
import { adminMocks, orderEstadoLabel } from "../../../../data/admin";
import type {
  AdminOrderEstado,
  AdminOrderRow,
} from "../../../../data/admin.types";
import { arrIncludesSome } from "../lib/facet-filter";
import {
  ADMIN_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_PAGE_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import { AdminDrawer } from "./admin-drawer";
import { OrderEstadoBadge } from "./admin-estado-badge";
import { DataTable } from "./data-table";

const ESTADOS: AdminOrderEstado[] = [
  "pendiente",
  "pagado",
  "entregado",
  "cancelado",
];

export function AdminOrdersView() {
  const [rows, setRows] = useState<AdminOrderRow[]>(() => [...adminMocks.orders]);
  const [selected, setSelected] = useState<AdminOrderRow | null>(null);
  const [draftEstado, setDraftEstado] = useState<AdminOrderEstado>("pendiente");
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[] | null>(
    null,
  );

  const openDetail = useCallback((row: AdminOrderRow) => {
    setSelected(row);
    setDraftEstado(row.estado);
  }, []);

  const saveEstado = useCallback(() => {
    if (!selected) return;
    setRows((prev) =>
      prev.map((row) =>
        row.id === selected.id ? { ...row, estado: draftEstado } : row,
      ),
    );
    setSelected((cur) =>
      cur ? { ...cur, estado: draftEstado } : cur,
    );
    toast.success("Estado del pedido actualizado");
  }, [selected, draftEstado]);

  const columns = useMemo<ColumnDef<AdminOrderRow, unknown>[]>(
    () => [
      {
        id: "id",
        accessorKey: "id",
        header: "ID",
        meta: { card: "primary", label: "ID" },
        cell: ({ row }) => (
          <span className="font-medium tabular-nums">{row.original.id}</span>
        ),
      },
      {
        id: "clienteNombre",
        accessorKey: "clienteNombre",
        header: "Cliente",
        meta: { card: "secondary", label: "Cliente" },
      },
      {
        id: "productoNombre",
        accessorKey: "productoNombre",
        header: "Producto",
        meta: { card: "secondary", label: "Producto" },
      },
      {
        id: "totalCentavos",
        accessorKey: "totalCentavos",
        header: "Total",
        meta: { card: "secondary", label: "Total" },
        cell: ({ row }) => (
          <span className="tabular-nums">
            {formatVariantPrice(row.original.totalCentavos, "USD")}
          </span>
        ),
      },
      {
        id: "estado",
        accessorKey: "estado",
        header: "Estado",
        meta: { card: "secondary", label: "Estado" },
        filterFn: arrIncludesSome,
        cell: ({ row }) => <OrderEstadoBadge estado={row.original.estado} />,
      },
      {
        id: "fecha",
        accessorKey: "fecha",
        header: "Fecha",
        meta: { card: "secondary", label: "Fecha" },
        cell: ({ row }) => formatAccountDate(row.original.fecha),
      },
    ],
    [],
  );

  return (
    <main data-testid="admin-orders" className={ADMIN_PAGE_CLASS}>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Pedidos
        </h1>
        <p className="text-sm text-muted">
          Listado mock — detalle en panel lateral (solo lectura + estado).
        </p>
      </header>

      <DataTable
        data={rows}
        columns={columns}
        getRowId={(row) => row.id}
        onRowClick={openDetail}
        facets={[
          {
            columnId: "estado",
            label: "Estado",
            options: ESTADOS.map((e) => ({
              value: e,
              label: orderEstadoLabel(e),
            })),
          },
        ]}
        bulkActions={[
          {
            id: "delete",
            label: "Eliminar seleccionados",
            tone: "danger",
            onAction: (ids) => setPendingDeleteIds(ids),
          },
          {
            id: "mark-paid",
            label: "Marcar pagado",
            onAction: (ids) => {
              setRows((prev) =>
                prev.map((row) =>
                  ids.includes(row.id) ? { ...row, estado: "pagado" } : row,
                ),
              );
              toast.success("Pedidos marcados como pagados");
            },
          },
        ]}
        empty={{
          title: "Sin pedidos",
          body: "No hay pedidos que coincidan con los filtros.",
        }}
        globalFilterFn={(row, _id, q) => {
          const needle = q.toLowerCase();
          const o = row.original;
          return (
            o.id.toLowerCase().includes(needle) ||
            o.clienteNombre.toLowerCase().includes(needle) ||
            o.clienteEmail.toLowerCase().includes(needle) ||
            o.productoNombre.toLowerCase().includes(needle) ||
            orderEstadoLabel(o.estado).toLowerCase().includes(needle)
          );
        }}
        testId="admin-orders-table"
      />

      <AdminDrawer
        open={selected != null}
        title={selected ? `Pedido ${selected.id}` : "Pedido"}
        onClose={() => setSelected(null)}
        testId="admin-order-drawer"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setSelected(null)}
              className={ADMIN_SECONDARY_CTA_CLASS}
            >
              Cerrar
            </button>
            <button type="button" onClick={saveEstado} className={ADMIN_CTA_CLASS}>
              Guardar estado
            </button>
          </div>
        }
      >
        {selected ? (
          <dl className="space-y-4 text-sm">
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted">
                Cliente
              </dt>
              <dd className="mt-1 text-text">{selected.clienteNombre}</dd>
              <dd className="text-muted">{selected.clienteEmail}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted">
                Producto
              </dt>
              <dd className="mt-1 text-text">{selected.productoNombre}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted">
                Total
              </dt>
              <dd className="mt-1 tabular-nums text-text">
                {formatVariantPrice(selected.totalCentavos, "USD")}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted">
                Fecha
              </dt>
              <dd className="mt-1 text-text">
                {formatAccountDate(selected.fecha)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted">
                Estado actual
              </dt>
              <dd className="mt-2">
                <OrderEstadoBadge estado={selected.estado} />
              </dd>
            </div>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium uppercase tracking-wide text-muted">
                Cambiar estado
              </span>
              <select
                className={ADMIN_INPUT_CLASS}
                value={draftEstado}
                onChange={(e) =>
                  setDraftEstado(e.target.value as AdminOrderEstado)
                }
              >
                {ESTADOS.map((e) => (
                  <option key={e} value={e}>
                    {orderEstadoLabel(e)}
                  </option>
                ))}
              </select>
            </label>
          </dl>
        ) : null}
      </AdminDrawer>

      <AlertModal
        open={pendingDeleteIds != null}
        title="Eliminar pedidos"
        description={`Vas a eliminar ${pendingDeleteIds?.length ?? 0} pedido(s). Acción mock.`}
        confirmLabel="Eliminar"
        onCancel={() => setPendingDeleteIds(null)}
        onConfirm={() => {
          if (pendingDeleteIds) {
            setRows((prev) =>
              prev.filter((row) => !pendingDeleteIds.includes(row.id)),
            );
            toast.success("Pedidos eliminados");
          }
          setPendingDeleteIds(null);
        }}
      />
    </main>
  );
}
