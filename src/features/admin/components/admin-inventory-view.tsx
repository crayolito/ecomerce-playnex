"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useMemo, useState } from "react";
import { toast } from "@/components/toast";
import { adminMocks } from "../../../../data/admin";
import type { AdminInventoryRow } from "../../../../data/admin.types";
import { stockTone } from "../lib/admin-metrics";
import {
  ADMIN_CTA_CLASS,
  ADMIN_PAGE_CLASS,
} from "../lib/admin-ui";
import { AdminImportModal } from "./admin-import-modal";
import { DataTable } from "./data-table";

export function AdminInventoryView() {
  const [rows] = useState<AdminInventoryRow[]>(() => [
    ...adminMocks.inventory,
  ]);
  const [importOpen, setImportOpen] = useState(false);

  const columns = useMemo<ColumnDef<AdminInventoryRow, unknown>[]>(
    () => [
      {
        id: "productName",
        accessorKey: "productName",
        header: "Producto",
        meta: { card: "primary", label: "Producto" },
        cell: ({ row }) => (
          <span className="font-medium">{row.original.productName}</span>
        ),
      },
      {
        id: "variantName",
        accessorKey: "variantName",
        header: "Variante",
        meta: { card: "secondary", label: "Variante" },
      },
      {
        id: "codigosDisponibles",
        accessorKey: "codigosDisponibles",
        header: "Disponibles",
        meta: { card: "secondary", label: "Disponibles" },
        cell: ({ row }) => {
          const tone = stockTone(row.original.codigosDisponibles);
          const color =
            tone === "danger"
              ? "text-danger"
              : tone === "warning"
                ? "text-warning"
                : "text-text";
          return (
            <span className={`font-medium tabular-nums ${color}`}>
              {row.original.codigosDisponibles}
            </span>
          );
        },
      },
      {
        id: "codigosUsados",
        accessorKey: "codigosUsados",
        header: "Usados",
        meta: { card: "secondary", label: "Usados" },
        cell: ({ row }) => (
          <span className="tabular-nums text-muted">
            {row.original.codigosUsados}
          </span>
        ),
      },
    ],
    [],
  );

  return (
    <main data-testid="admin-inventory" className={ADMIN_PAGE_CLASS}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
            Inventario de códigos
          </h1>
          <p className="text-sm text-muted">
            Stock bajo (&lt;10) en ámbar; sin stock en rojo.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setImportOpen(true)}
          className={ADMIN_CTA_CLASS}
        >
          Importar códigos
        </button>
      </header>

      <DataTable
        data={rows}
        columns={columns}
        getRowId={(row) => row.id}
        empty={{
          title: "Sin inventario",
          body: "No hay filas de inventario que coincidan.",
          ctaLabel: "Importar códigos",
          onCtaClick: () => setImportOpen(true),
        }}
        bulkActions={[
          {
            id: "noop-import",
            label: "Importar para seleccionados",
            onAction: () => setImportOpen(true),
          },
        ]}
        globalFilterFn={(row, _id, q) => {
          const needle = q.toLowerCase();
          const r = row.original;
          return (
            r.productName.toLowerCase().includes(needle) ||
            r.variantName.toLowerCase().includes(needle)
          );
        }}
        testId="admin-inventory-table"
      />

      <AdminImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onSubmit={(lineCount) => {
          setImportOpen(false);
          toast.success(
            `Importación mock: ${lineCount} código${lineCount === 1 ? "" : "s"} (sin persistir)`,
          );
        }}
      />
    </main>
  );
}
