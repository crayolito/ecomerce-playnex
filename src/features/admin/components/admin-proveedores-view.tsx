"use client";

import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { useMemo } from "react";
import { StatusBadge } from "@/features/account/components/status-badge";
import {
  BadgeCheckIcon,
  BadgeShieldIcon,
  BadgeXIcon,
} from "@/features/account/components/status-badge-icons";
import { formatAccountDate } from "@/features/account/lib/format-account-date";
import {
  adminMocks,
  countProductsForSupplier,
  supplierConnectionLabel,
  supplierStatusLabel,
} from "../../../../data/admin";
import type { AdminSupplier } from "../../../../data/admin.types";
import { ADMIN_LINK_CLASS, ADMIN_PAGE_CLASS } from "../lib/admin-ui";
import { DataTable } from "./data-table";

function SupplierStatusBadge({ status }: { status: AdminSupplier["status"] }) {
  const tone =
    status === "activo"
      ? "success"
      : status === "inactivo"
        ? "danger"
        : "muted";
  const icon =
    status === "activo" ? (
      <BadgeCheckIcon />
    ) : status === "inactivo" ? (
      <BadgeXIcon />
    ) : (
      <BadgeShieldIcon />
    );
  return (
    <StatusBadge label={supplierStatusLabel(status)} tone={tone} icon={icon} />
  );
}

export function AdminProveedoresView() {
  const { suppliers, products } = adminMocks;

  const rows = useMemo(
    () =>
      suppliers.map((s) => ({
        ...s,
        productCount: countProductsForSupplier(products, s.id),
      })),
    [suppliers, products],
  );

  type Row = (typeof rows)[number];

  const columns = useMemo<ColumnDef<Row, unknown>[]>(
    () => [
      {
        id: "name",
        accessorKey: "name",
        header: "Proveedor",
        meta: { card: "primary", label: "Proveedor" },
        cell: ({ row }) => (
          <span className="font-medium">{row.original.name}</span>
        ),
      },
      {
        id: "connectionType",
        accessorKey: "connectionType",
        header: "Conexión",
        meta: { card: "secondary", label: "Conexión" },
        cell: ({ row }) =>
          supplierConnectionLabel(row.original.connectionType),
      },
      {
        id: "status",
        accessorKey: "status",
        header: "Estado",
        meta: { card: "secondary", label: "Estado" },
        cell: ({ row }) => (
          <SupplierStatusBadge status={row.original.status} />
        ),
      },
      {
        id: "productCount",
        accessorKey: "productCount",
        header: "Productos",
        meta: { card: "secondary", label: "Productos" },
        cell: ({ row }) => (
          <span className="tabular-nums">{row.original.productCount}</span>
        ),
      },
      {
        id: "lastSyncAt",
        accessorKey: "lastSyncAt",
        header: "Última sync",
        meta: { card: "secondary", label: "Última sync" },
        cell: ({ row }) => {
          const { connectionType, lastSyncAt } = row.original;
          if (connectionType !== "api" || !lastSyncAt) {
            return <span className="text-muted">—</span>;
          }
          return formatAccountDate(lastSyncAt.slice(0, 10));
        },
      },
      {
        id: "actions",
        enableSorting: false,
        header: "Acción",
        meta: { card: "secondary", label: "Acción" },
        cell: ({ row }) => (
          <Link
            href={`/admin/productos?f.supplierId=${encodeURIComponent(row.original.id)}`}
            className={ADMIN_LINK_CLASS}
            onClick={(e) => e.stopPropagation()}
          >
            Ver productos
          </Link>
        ),
      },
    ],
    [],
  );

  return (
    <main data-testid="admin-proveedores" className={ADMIN_PAGE_CLASS}>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Proveedores
        </h1>
        <p className="text-sm text-muted">
          Catálogo mock de proveedores. Sin API real todavía.
        </p>
      </header>

      <DataTable
        data={rows}
        columns={columns}
        getRowId={(row) => row.id}
        empty={{
          title: "Sin proveedores",
          body: "No hay proveedores cargados en el mock.",
        }}
        globalFilterFn={(row, _id, q) => {
          const needle = q.toLowerCase();
          const s = row.original;
          return (
            s.name.toLowerCase().includes(needle) ||
            supplierConnectionLabel(s.connectionType)
              .toLowerCase()
              .includes(needle) ||
            supplierStatusLabel(s.status).toLowerCase().includes(needle)
          );
        }}
        testId="admin-proveedores-table"
      />
    </main>
  );
}
