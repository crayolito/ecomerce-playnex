"use client";

import Link from "next/link";
import { useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { adminMocks, orderEstadoLabel } from "../../../../data/admin";
import type { AdminOrderRow } from "../../../../data/admin.types";
import { StatCard } from "@/features/account/components/stat-card";
import { formatAccountDate } from "@/features/account/lib/format-account-date";
import { formatVariantPrice } from "@/features/product-detail/lib/format-variant-price";
import {
  countLowStock,
  countPendingOrders,
  sumSalesForDate,
} from "../lib/admin-metrics";
import { filterPendingManualDeliveries } from "../lib/manual-delivery";
import { ADMIN_LINK_CLASS, ADMIN_PAGE_CLASS } from "../lib/admin-ui";
import {
  AdminDeliveriesIcon,
  AdminOrdersIcon,
  AdminPendingIcon,
  AdminSalesIcon,
  AdminStockIcon,
  AdminTicketsIcon,
} from "./admin-nav-icons";
import { DataTable } from "./data-table";
import { OrderEstadoBadge } from "./admin-estado-badge";

export function AdminDashboard() {
  const { dashboard, orders, inventory, manualDeliveries } = adminMocks;

  const salesCents = useMemo(
    () => sumSalesForDate(orders, dashboard.asOfDate),
    [orders, dashboard.asOfDate],
  );
  const pending = useMemo(() => countPendingOrders(orders), [orders]);
  const lowStock = useMemo(() => countLowStock(inventory), [inventory]);
  const pendingManual = useMemo(
    () => filterPendingManualDeliveries(manualDeliveries).length,
    [manualDeliveries],
  );

  const latestOrders = useMemo(
    () =>
      [...orders].sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 5),
    [orders],
  );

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
        cell: ({ row }) => <OrderEstadoBadge estado={row.original.estado} />,
        filterFn: (row, _id, value: string[]) => {
          if (!value?.length) return true;
          return value.includes(row.original.estado);
        },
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
    <main data-testid="admin-dashboard" className={ADMIN_PAGE_CLASS}>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Dashboard
        </h1>
        <p className="text-sm text-muted">
          Resumen del {formatAccountDate(dashboard.asOfDate)} (mock).
        </p>
      </header>

      <section
        aria-label="Métricas del día"
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4 sm:gap-4"
      >
        <StatCard
          label="Ventas del día"
          value={salesCents}
          formatValue={(n) => formatVariantPrice(Math.max(0, Math.round(n)), "USD")}
          icon={<AdminSalesIcon className="h-5 w-5" />}
          testId="admin-stat-ventas"
        />
        <StatCard
          label="Pedidos pendientes"
          value={pending}
          icon={<AdminPendingIcon className="h-5 w-5" />}
          testId="admin-stat-pendientes"
        />
        <StatCard
          label="Tickets abiertos"
          value={dashboard.ticketsAbiertos}
          icon={<AdminTicketsIcon className="h-5 w-5" />}
          testId="admin-stat-tickets"
        />
        <StatCard
          label="Stock bajo"
          value={lowStock}
          icon={<AdminStockIcon className="h-5 w-5" />}
          testId="admin-stat-stock"
          footer={
            <Link href="/admin/inventario" className={ADMIN_LINK_CLASS}>
              Ver inventario
            </Link>
          }
        />
        <StatCard
          label="Entregas manuales pendientes"
          value={pendingManual}
          icon={<AdminDeliveriesIcon className="h-5 w-5" />}
          testId="admin-stat-entregas"
          footer={
            <Link href="/admin/entregas-manuales" className={ADMIN_LINK_CLASS}>
              Ver cola
            </Link>
          }
        />
      </section>

      <section aria-labelledby="admin-latest-orders-heading" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="flex items-center gap-2">
            <AdminOrdersIcon className="h-5 w-5 text-action" />
            <h2
              id="admin-latest-orders-heading"
              className="text-base font-semibold text-text"
            >
              Últimos pedidos
            </h2>
          </div>
          <Link href="/admin/pedidos" className={ADMIN_LINK_CLASS}>
            Ver todos
          </Link>
        </div>
        <DataTable
          compact
          compactLimit={5}
          data={latestOrders}
          columns={columns}
          getRowId={(row) => row.id}
          empty={{
            title: "Sin pedidos",
            body: "Cuando lleguen pedidos aparecerán aquí.",
          }}
          globalFilterFn={(row, _id, q) => {
            const needle = q.toLowerCase();
            const o = row.original;
            return (
              o.id.toLowerCase().includes(needle) ||
              o.clienteNombre.toLowerCase().includes(needle) ||
              o.productoNombre.toLowerCase().includes(needle) ||
              orderEstadoLabel(o.estado).toLowerCase().includes(needle)
            );
          }}
          testId="admin-dashboard-orders"
        />
      </section>
    </main>
  );
}
