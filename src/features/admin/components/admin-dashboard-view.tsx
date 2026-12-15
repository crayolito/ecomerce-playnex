"use client";

import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, type ReactNode } from "react";
import { StatCard } from "@/features/account/components/stat-card";
import { StatusBadge, type StatusBadgeTone } from "@/features/account/components/status-badge";
import { BadgeCheckIcon, BadgeClockIcon, BadgeDotIcon, BadgeXIcon } from "@/features/account/components/status-badge-icons";
import { formatAccountDate } from "@/features/account/lib/format-account-date";
import { orderStatusLabel } from "@/features/cuenta/lib/status-labels";
import { amountToCents, formatCents } from "@/lib/currency/money";
import { isStoreCurrency } from "@/lib/currency/store-currency";
import type { DashboardDTO } from "../application/get-dashboard-metrics";
import { ADMIN_CTA_CLASS, ADMIN_LINK_CLASS, ADMIN_PAGE_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";
import { ConfigAlert } from "./admin-config-cards";
import { AdminDeliveriesIcon, AdminOrdersIcon, AdminPendingIcon, AdminSalesIcon, AdminStockIcon, AdminSuppliersIcon, AdminTicketsIcon } from "./admin-nav-icons";
import { DataTable } from "./data-table";

type LatestOrder = DashboardDTO["latestOrders"][number];
type CountMetric = DashboardDTO["lowStock"];
type StatusCount = DashboardDTO["ordersByStatus"][number];

const WINDOW_DAYS = [7, 30, 90] as const;

const ORDER_STATUS_TONE: Record<string, StatusBadgeTone> = {
  pending_payment: "warning",
  paid: "action",
  fulfilling: "action",
  completed: "success",
  expired: "muted",
  cancelled: "danger",
};

function orderStatusIcon(status: string) {
  if (status === "pending_payment") return <BadgeClockIcon />;
  if (status === "cancelled") return <BadgeXIcon />;
  if (status === "paid" || status === "fulfilling" || status === "completed") return <BadgeCheckIcon />;
  return <BadgeDotIcon />;
}

/** Estados reales de `orders.status` con el copy del repo (nunca el enum del mock). */
function OrderStatusBadge({ status }: { status: string }) {
  return <StatusBadge label={orderStatusLabel(status)} tone={ORDER_STATUS_TONE[status] ?? "muted"} icon={orderStatusIcon(status)} />;
}

/** `created_at::text` trae `YYYY-MM-DD hh:mm:ss+00`; se presenta el día en UTC. */
function formatOrderDay(iso: string): string {
  const day = iso.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? formatAccountDate(day) : iso;
}

/** Moneda explícita junto al importe; nunca suma ni convierte monedas. */
function formatAmount(amount: string, currency: string): string {
  return isStoreCurrency(currency) ? formatCents(amountToCents(amount), currency) : `${currency} ${amount}`;
}

function CardShell({ label, icon, children, footer, testId }: { label: string; icon: ReactNode; children: ReactNode; footer?: ReactNode; testId: string }) {
  return (
    <article data-testid={testId} className="flex flex-col gap-3 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5">
      <div className="flex items-start gap-3">
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-bg text-action-text">{icon}</span>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
          {children}
        </div>
      </div>
      {footer ? <div className="min-w-0">{footer}</div> : null}
    </article>
  );
}

/** "No disponible" con su motivo corto: una fuente ausente nunca se presenta como 0. */
function InfoCard({ label, value, note, icon, footer, testId }: { label: string; value: string; note: string; icon: ReactNode; footer?: ReactNode; testId: string }) {
  return (
    <CardShell label={label} icon={icon} footer={footer} testId={testId}>
      <p className="text-base font-semibold text-text sm:text-xl">{value}</p>
      <p className="text-xs leading-relaxed text-muted">{note}</p>
    </CardShell>
  );
}

function CountTile({ label, metric, reason, icon, footer, testId }: { label: string; metric: CountMetric; reason: string; icon: ReactNode; footer?: ReactNode; testId: string }) {
  if (metric.status === "unavailable") return <InfoCard label={label} value="No disponible" note={reason} icon={icon} footer={footer} testId={testId} />;
  return <StatCard label={label} value={metric.count} icon={icon} footer={footer} testId={testId} />;
}

function OrdersByStatusCard({ rows, needsAttention }: { rows: StatusCount[]; needsAttention: number }) {
  return (
    <CardShell label="Pedidos por estado" icon={<AdminOrdersIcon className="h-5 w-5" />} testId="admin-stat-pedidos-por-estado"
      footer={<Link href="/admin/pedidos" className={ADMIN_LINK_CLASS}>Ver pedidos</Link>}>
      <p className="text-xs text-muted">Requieren atención</p>
      <p className="text-xl font-semibold tabular-nums text-text sm:text-2xl">{needsAttention}</p>
      <ul className="space-y-1 pt-1" aria-label="Conteo por estado">
        {rows.length === 0 ? (
          <li className="text-sm text-muted">Sin pedidos en la ventana.</li>
        ) : (
          rows.map((row) => (
            <li key={row.status} className="flex items-baseline justify-between gap-2 text-sm">
              <span className="min-w-0 truncate text-muted">{orderStatusLabel(row.status)}</span>
              <span className="font-medium tabular-nums text-text">{row.count}</span>
            </li>
          ))
        )}
      </ul>
    </CardShell>
  );
}

function ProviderBalanceTile({ balance }: { balance: DashboardDTO["providerBalance"] }) {
  const icon = <AdminSuppliersIcon className="h-5 w-5" />;
  if (balance.status === "unavailable") {
    return <InfoCard label="Saldo proveedor (US$)" value="No disponible" note="Se muestra cuando Vemper (0008) exponga el saldo." icon={icon} testId="admin-stat-proveedor" />;
  }
  if (balance.usd === null) {
    return <InfoCard label="Saldo proveedor (US$)" value="Sin dato" note="Vemper todavía no reportó un saldo." icon={icon} testId="admin-stat-proveedor" />;
  }
  return <StatCard label="Saldo proveedor (US$)" value={amountToCents(balance.usd)} formatValue={(n) => formatCents(n, "USD")} icon={icon} testId="admin-stat-proveedor" />;
}

function TicketsTile({ tickets }: { tickets: DashboardDTO["recentTickets"] }) {
  const icon = <AdminTicketsIcon className="h-5 w-5" />;
  if (tickets.status === "unavailable") {
    return <InfoCard label="Tickets recientes" value="No disponible" note="La tabla de tickets todavía no existe." icon={icon} testId="admin-stat-tickets" />;
  }
  return <StatCard label="Tickets recientes" value={tickets.items.length} icon={icon} testId="admin-stat-tickets" />;
}

function WindowSelector({ days }: { days: number }) {
  const router = useRouter();
  return (
    <div role="group" aria-label="Ventana de tiempo" className="flex flex-wrap items-center gap-2">
      {WINDOW_DAYS.map((option) => (
        <button key={option} type="button" aria-pressed={option === days} onClick={() => router.push(`?days=${option}`)}
          className={option === days ? ADMIN_CTA_CLASS : ADMIN_SECONDARY_CTA_CLASS}>
          {option} días
        </button>
      ))}
    </div>
  );
}

export function AdminDashboardView({ data }: { data: DashboardDTO }) {
  const columns = useMemo<ColumnDef<LatestOrder, unknown>[]>(
    () => [
      {
        id: "publicCode",
        accessorKey: "publicCode",
        header: "Pedido",
        meta: { card: "primary", label: "Pedido" },
        cell: ({ row }) => <span className="font-medium">{row.original.publicCode}</span>,
      },
      {
        id: "createdAt",
        accessorKey: "createdAt",
        header: "Fecha",
        meta: { card: "secondary", label: "Fecha" },
        cell: ({ row }) => formatOrderDay(row.original.createdAt),
      },
      {
        id: "status",
        accessorKey: "status",
        header: "Estado",
        meta: { card: "secondary", label: "Estado" },
        cell: ({ row }) => <OrderStatusBadge status={row.original.status} />,
      },
      {
        id: "total",
        accessorKey: "total",
        header: "Total",
        meta: { card: "secondary", label: "Total" },
        cell: ({ row }) => <span className="tabular-nums">{formatAmount(row.original.total, row.original.currency)}</span>,
      },
    ],
    [],
  );

  return (
    <main data-testid="admin-dashboard" className={ADMIN_PAGE_CLASS}>
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Dashboard</h1>
          <p className="text-sm text-muted">Últimos {data.days} días · datos en vivo, calculados en el servidor.</p>
        </div>
        <WindowSelector days={data.days} />
      </header>

      {data.fxMissing ? (
        <ConfigAlert tone="warning">
          Tipo de cambio no cargado: la tienda no puede calcular precios en BOB.{" "}
          <Link href="/admin/configuracion" className={ADMIN_LINK_CLASS}>Revisar en Configuración</Link>
        </ConfigAlert>
      ) : null}

      <section aria-labelledby="admin-dash-ventas-heading" className="space-y-3">
        <h2 id="admin-dash-ventas-heading" className="text-base font-semibold text-text">Ventas y pedidos</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
          <StatCard label="Ventas BOB" value={amountToCents(data.salesBob)} formatValue={(n) => formatCents(n, "BOB")}
            icon={<AdminSalesIcon className="h-5 w-5" />} testId="admin-stat-ventas-bob" />
          <StatCard label="Ventas USD (US$)" value={amountToCents(data.salesUsd)} formatValue={(n) => formatCents(n, "USD")}
            icon={<AdminSalesIcon className="h-5 w-5" />} testId="admin-stat-ventas-usd" />
          <div className="sm:col-span-2">
            <OrdersByStatusCard rows={data.ordersByStatus} needsAttention={data.needsAttention} />
          </div>
        </div>
      </section>

      <section aria-labelledby="admin-dash-operacion-heading" className="space-y-3">
        <h2 id="admin-dash-operacion-heading" className="text-base font-semibold text-text">Operación</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
          <CountTile label="Variantes con stock bajo" metric={data.lowStock} reason="Lectura de stock no disponible."
            icon={<AdminStockIcon className="h-5 w-5" />} testId="admin-stat-stock"
            footer={<Link href="/admin/inventario" className={ADMIN_LINK_CLASS}>Ver inventario</Link>} />
          <CountTile label="Entregas manuales vencidas" metric={data.manualOverdue} reason="Requiere la migración de Entrega (0007)."
            icon={<AdminDeliveriesIcon className="h-5 w-5" />} testId="admin-stat-entregas"
            footer={<Link href="/admin/entregas-manuales" className={ADMIN_LINK_CLASS}>Ver entregas</Link>} />
          <CountTile label="Cola antifraude" metric={data.fraudQueue} reason="Requiere la tabla de Antifraude (0006)."
            icon={<AdminPendingIcon className="h-5 w-5" />} testId="admin-stat-fraude" />
          <ProviderBalanceTile balance={data.providerBalance} />
          <TicketsTile tickets={data.recentTickets} />
        </div>
      </section>

      <section aria-labelledby="admin-latest-orders-heading" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="flex items-center gap-2">
            <AdminOrdersIcon className="h-5 w-5 text-action-text" />
            <h2 id="admin-latest-orders-heading" className="text-base font-semibold text-text">Últimos pedidos</h2>
          </div>
          <Link href="/admin/pedidos" className={ADMIN_LINK_CLASS}>Ver todos</Link>
        </div>
        <DataTable compact compactLimit={5} data={data.latestOrders} columns={columns} getRowId={(row) => row.id}
          empty={{ title: "Sin pedidos", body: "Cuando lleguen pedidos aparecerán aquí." }} testId="admin-dashboard-orders" />
      </section>
    </main>
  );
}
