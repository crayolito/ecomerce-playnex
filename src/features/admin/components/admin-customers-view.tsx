"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useMemo, useState } from "react";
import { AlertModal } from "@/components/alert-modal";
import { toast } from "@/components/toast";
import { formatAccountDate } from "@/features/account/lib/format-account-date";
import { formatVariantPrice } from "@/features/product-detail/lib/format-variant-price";
import { adminMocks, customerRoleLabel } from "../../../../data/admin";
import type { AdminCustomerRow } from "../../../../data/admin.types";
import { arrIncludesSome } from "../lib/facet-filter";
import { ADMIN_PAGE_CLASS } from "../lib/admin-ui";
import { CustomerRoleBadge } from "./admin-estado-badge";
import { DataTable } from "./data-table";

export function AdminCustomersView() {
  const [rows, setRows] = useState<AdminCustomerRow[]>(() => [
    ...adminMocks.customers,
  ]);
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[] | null>(
    null,
  );

  const columns = useMemo<ColumnDef<AdminCustomerRow, unknown>[]>(
    () => [
      {
        id: "nombre",
        accessorKey: "nombre",
        header: "Nombre",
        meta: { card: "primary", label: "Nombre" },
        cell: ({ row }) => (
          <span className="font-medium">{row.original.nombre}</span>
        ),
      },
      {
        id: "email",
        accessorKey: "email",
        header: "Correo",
        meta: { card: "secondary", label: "Correo" },
      },
      {
        id: "rol",
        accessorKey: "rol",
        header: "Rol",
        meta: { card: "secondary", label: "Rol" },
        filterFn: arrIncludesSome,
        cell: ({ row }) => <CustomerRoleBadge rol={row.original.rol} />,
      },
      {
        id: "fechaRegistro",
        accessorKey: "fechaRegistro",
        header: "Registro",
        meta: { card: "secondary", label: "Registro" },
        cell: ({ row }) => formatAccountDate(row.original.fechaRegistro),
      },
      {
        id: "totalGastadoCentavos",
        accessorKey: "totalGastadoCentavos",
        header: "Total gastado",
        meta: { card: "secondary", label: "Total gastado" },
        cell: ({ row }) => (
          <span className="tabular-nums">
            {formatVariantPrice(row.original.totalGastadoCentavos, "USD")}
          </span>
        ),
      },
    ],
    [],
  );

  return (
    <main data-testid="admin-customers" className={ADMIN_PAGE_CLASS}>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Clientes
        </h1>
        <p className="text-sm text-muted">
          Usuarios mock — incluye el usuario del panel de cuenta.
        </p>
      </header>

      <DataTable
        data={rows}
        columns={columns}
        getRowId={(row) => row.id}
        facets={[
          {
            columnId: "rol",
            label: "Rol",
            options: [
              { value: "cliente", label: customerRoleLabel("cliente") },
              { value: "revendedor", label: customerRoleLabel("revendedor") },
            ],
          },
        ]}
        bulkActions={[
          {
            id: "delete",
            label: "Eliminar seleccionados",
            tone: "danger",
            onAction: (ids) => setPendingDeleteIds(ids),
          },
        ]}
        empty={{
          title: "Sin clientes",
          body: "No hay clientes que coincidan con los filtros.",
        }}
        globalFilterFn={(row, _id, q) => {
          const needle = q.toLowerCase();
          const c = row.original;
          return (
            c.nombre.toLowerCase().includes(needle) ||
            c.email.toLowerCase().includes(needle) ||
            customerRoleLabel(c.rol).toLowerCase().includes(needle)
          );
        }}
        testId="admin-customers-table"
      />

      <AlertModal
        open={pendingDeleteIds != null}
        title="Eliminar clientes"
        description={`Vas a eliminar ${pendingDeleteIds?.length ?? 0} cliente(s). Acción mock.`}
        confirmLabel="Eliminar"
        onCancel={() => setPendingDeleteIds(null)}
        onConfirm={() => {
          if (pendingDeleteIds) {
            setRows((prev) =>
              prev.filter((row) => !pendingDeleteIds.includes(row.id)),
            );
            toast.success("Clientes eliminados");
          }
          setPendingDeleteIds(null);
        }}
      />
    </main>
  );
}
