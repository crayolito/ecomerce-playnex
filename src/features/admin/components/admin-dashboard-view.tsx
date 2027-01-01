"use client";

import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { StatCard } from "@/features/account/components/stat-card";
import { amountToCents, formatCents, formatStoreMoney } from "@/lib/currency/money";
import { isStoreCurrency } from "@/lib/currency/store-currency";
import type { DashboardDTO } from "../application/get-dashboard-metrics";
import {
  ADMIN_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_LINK_CLASS,
  ADMIN_PAGE_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import { ConfigAlert } from "./admin-config-cards";
import { ORDER_STATUS_LABEL } from "./admin-estado-badge";
import { AdminCustomersIcon, AdminOrdersIcon, AdminSalesIcon, AdminSuppliersIcon } from "./admin-nav-icons";
import { DataTable } from "./data-table";

type TopProductRow = DashboardDTO["topProducts"][number];
type TopCustomerRow = DashboardDTO["topCustomers"][number];

const WINDOW_DAYS = [7, 30, 90] as const;

/** Moneda explícita junto al importe; nunca suma ni convierte monedas. */
function formatAmount(amount: string, currency: string): string {
  return isStoreCurrency(currency) ? formatStoreMoney(amount, currency) : `${currency} ${amount}`;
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

function OrdersByStatusCard({ rows, needsAttention }: { rows: DashboardDTO["ordersByStatus"]; needsAttention: number }) {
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
              <span className="min-w-0 truncate text-muted">
                {ORDER_STATUS_LABEL[row.status as keyof typeof ORDER_STATUS_LABEL] ?? row.status}
              </span>
              <span className="font-medium tabular-nums text-text">{row.count}</span>
            </li>
          ))
        )}
      </ul>
    </CardShell>
  );
}

export function WindowSelector({ days, range }: { days: number; range: DashboardDTO["range"] }) {
  const router = useRouter();
  const isRange = range !== null;
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(range?.from ?? "");
  const [to, setTo] = useState(range?.to ?? "");
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const applyRange = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return;
    router.push(`?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative flex flex-col items-stretch gap-2 sm:items-end">
      <div role="group" aria-label="Ventana de tiempo" className="flex flex-wrap items-center gap-2">
        {WINDOW_DAYS.map((option) => (
          <button key={option} type="button" aria-pressed={!isRange && option === days} onClick={() => router.push(`?days=${option}`)}
            className={!isRange && option === days ? ADMIN_CTA_CLASS : ADMIN_SECONDARY_CTA_CLASS}>
            {option} días
          </button>
        ))}
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-pressed={isRange}
          aria-controls="admin-dashboard-range"
          onClick={() => setOpen((wasOpen) => !wasOpen)}
          className={isRange ? ADMIN_CTA_CLASS : ADMIN_SECONDARY_CTA_CLASS}
        >
          Personalizado
        </button>
      </div>
      {open ? (
        <div
          id="admin-dashboard-range"
          role="dialog"
          aria-label="Rango personalizado"
          data-testid="admin-dashboard-range"
          className="absolute right-0 top-full z-30 mt-2 flex w-[min(20rem,calc(100vw-2rem))] flex-col gap-3 rounded-xl border border-surface bg-surface p-3 shadow-elevate-lg"
        >
          <label className="flex flex-col gap-1 text-xs text-muted">
            Desde
            <input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} className={ADMIN_INPUT_CLASS} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            Hasta
            <input type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} className={ADMIN_INPUT_CLASS} />
          </label>
          <div className="flex justify-end">
            <button type="button" className={ADMIN_CTA_CLASS} disabled={!from || !to} onClick={applyRange}>
              Aplicar
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function AdminDashboardView({ data }: { data: DashboardDTO }) {
  const productColumns = useMemo<ColumnDef<TopProductRow, unknown>[]>(
    () => [
      {
        id: "productTitle",
        accessorKey: "productTitle",
        header: "Producto",
        meta: { card: "primary", label: "Producto" },
        cell: ({ row }) => (
          <span className="font-medium">
            {row.original.productTitle}
            {row.original.variantName ? <span className="block text-xs text-muted">{row.original.variantName}</span> : null}
          </span>
        ),
      },
      {
        id: "quantity",
        accessorKey: "quantity",
        header: "Vendidos",
        meta: { card: "secondary", label: "Vendidos" },
        cell: ({ row }) => <span className="tabular-nums">{row.original.quantity}</span>,
      },
      {
        id: "total",
        accessorKey: "total",
        header: "Importe",
        meta: { card: "secondary", label: "Importe" },
        cell: ({ row }) => <span className="tabular-nums">{formatAmount(row.original.total, row.original.currency)}</span>,
      },
    ],
    [],
  );

  const customerColumns = useMemo<ColumnDef<TopCustomerRow, unknown>[]>(
    () => [
      {
        id: "label",
        accessorKey: "label",
        header: "Cliente",
        meta: { card: "primary", label: "Cliente" },
        cell: ({ row }) => (
          <span className="font-medium">
            {row.original.label}
            {row.original.label !== row.original.email ? <span className="block text-xs text-muted">{row.original.email}</span> : null}
          </span>
        ),
      },
      {
        id: "orderCount",
        accessorKey: "orderCount",
        header: "Pedidos",
        meta: { card: "secondary", label: "Pedidos" },
        cell: ({ row }) => <span className="tabular-nums">{row.original.orderCount}</span>,
      },
      {
        id: "total",
        accessorKey: "total",
        header: "Total comprado",
        meta: { card: "secondary", label: "Total" },
        cell: ({ row }) => <span className="tabular-nums">{formatAmount(row.original.total, row.original.currency)}</span>,
      },
    ],
    [],
  );

  const windowLabel = data.range
    ? `Del ${data.range.from} al ${data.range.to} (${data.days} días)`
    : `Últimos ${data.days} días`;

  return (
    <main data-testid="admin-dashboard" className={ADMIN_PAGE_CLASS}>
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Dashboard</h1>
          <p className="text-sm text-muted">{windowLabel} · datos en vivo, calculados en el servidor.</p>
        </div>
        <WindowSelector days={data.days} range={data.range} />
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

      <section aria-labelledby="admin-top-products-heading" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="flex items-center gap-2">
            <AdminSuppliersIcon className="h-5 w-5 text-action-text" />
            <h2 id="admin-top-products-heading" className="text-base font-semibold text-text">Top 5 productos más vendidos</h2>
          </div>
        </div>
        <DataTable compact compactLimit={5} data={data.topProducts} columns={productColumns} getRowId={(row) => `${row.variantId}:${row.currency}`}
          empty={{ title: "Sin ventas", body: "Cuando haya productos vendidos en la ventana aparecerán aquí." }} testId="admin-dashboard-top-products" />
      </section>

      <section aria-labelledby="admin-top-customers-heading" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="flex items-center gap-2">
            <AdminCustomersIcon className="h-5 w-5 text-action-text" />
            <h2 id="admin-top-customers-heading" className="text-base font-semibold text-text">Top 5 clientes que más compraron</h2>
          </div>
        </div>
        <DataTable compact compactLimit={5} data={data.topCustomers} columns={customerColumns} getRowId={(row) => `${row.email}:${row.currency}`}
          empty={{ title: "Sin compradores", body: "Cuando haya compras en la ventana aparecerán aquí." }} testId="admin-dashboard-top-customers" />
      </section>
    </main>
  );
}
