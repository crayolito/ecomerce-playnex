"use client";

import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { formatStoreMoney } from "@/lib/currency/money";
import type { PaymentsDashboardDTO } from "../application/get-payments-dashboard";
import {
  ADMIN_LINK_CLASS,
  ADMIN_PAGE_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import { paymentMethodLabel } from "../lib/order-display-labels";
import { WindowSelector } from "./admin-dashboard-view";
import { DataTable } from "./data-table";

type PaidProductRow = PaymentsDashboardDTO["products"][number];

const NO_METHOD_LABEL = "Sin método registrado";

function formatBob(amount: string): string {
  return formatStoreMoney(amount, "BOB");
}

function methodLabel(methodCode: string | null): string {
  return methodCode === null || methodCode === ""
    ? NO_METHOD_LABEL
    : paymentMethodLabel(methodCode);
}

function pageCountOf(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

export function AdminPaymentsDashboardView({
  data,
}: {
  data: PaymentsDashboardDTO;
}) {
  const router = useRouter();

  const productColumns = useMemo<ColumnDef<PaidProductRow, unknown>[]>(
    () => [
      {
        id: "productTitle",
        accessorKey: "productTitle",
        header: "Producto",
        meta: { card: "primary", label: "Producto" },
        cell: ({ row }) => (
          <span className="font-medium">
            {row.original.productTitle}
            {row.original.variantName ? (
              <span className="block text-xs text-muted">
                {row.original.variantName}
              </span>
            ) : null}
          </span>
        ),
      },
      {
        id: "methodCode",
        accessorKey: "methodCode",
        header: "Método",
        meta: { card: "secondary", label: "Método" },
        cell: ({ row }) => <span>{methodLabel(row.original.methodCode)}</span>,
      },
      {
        id: "quantity",
        accessorKey: "quantity",
        header: "Vendidos",
        meta: { card: "secondary", label: "Vendidos" },
        cell: ({ row }) => (
          <span className="tabular-nums">{row.original.quantity}</span>
        ),
      },
      {
        id: "revenueBob",
        accessorKey: "revenueBob",
        header: "Ingreso",
        meta: { card: "secondary", label: "Ingreso" },
        cell: ({ row }) => (
          <span className="tabular-nums">
            {formatBob(row.original.revenueBob)}
          </span>
        ),
      },
      {
        id: "costBob",
        accessorKey: "costBob",
        header: "Costo",
        meta: { card: "secondary", label: "Costo" },
        cell: ({ row }) => (
          <span className="tabular-nums">
            {row.original.costBob === null
              ? "—"
              : formatBob(row.original.costBob)}
          </span>
        ),
      },
      {
        id: "profitBob",
        accessorKey: "profitBob",
        header: "Ganancia",
        meta: { card: "secondary", label: "Ganancia" },
        cell: ({ row }) => (
          <span className="tabular-nums">
            {row.original.profitBob === null
              ? "—"
              : formatBob(row.original.profitBob)}
          </span>
        ),
      },
    ],
    [],
  );

  const windowLabel = data.range
    ? `Del ${data.range.from} al ${data.range.to} (${data.days} días)`
    : `Últimos ${data.days} días`;
  const pageCount = pageCountOf(data.productsTotal, data.pageSize);

  const hrefForPage = (page: number): string => {
    const params = new URLSearchParams();
    if (data.range) {
      params.set("from", data.range.from);
      params.set("to", data.range.to);
    } else {
      params.set("days", String(data.days));
    }
    if (page > 1) params.set("page", String(page));
    return `/admin/pagos?${params.toString()}`;
  };

  return (
    <main data-testid="admin-payments-dashboard" className={ADMIN_PAGE_CLASS}>
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
            Pagos
          </h1>
          <p className="text-sm text-muted">
            {windowLabel} · ingresos por método y productos pagados, calculados
            en el servidor.
          </p>
        </div>
        <div className="flex flex-col items-stretch gap-2 sm:items-end">
          <WindowSelector days={data.days} range={data.range} />
          <Link
            href="/admin/configuracion/pagos"
            className={ADMIN_LINK_CLASS}
          >
            Configurar pagos y QR
          </Link>
        </div>
      </header>

      <section
        aria-labelledby="admin-payments-methods-heading"
        className="space-y-3"
      >
        <h2
          id="admin-payments-methods-heading"
          className="text-base font-semibold text-text"
        >
          Ingresos por método de pago
        </h2>
        <div
          data-testid="admin-payments-methods"
          className="overflow-x-auto rounded-xl bg-surface shadow-elevate-sm"
        >
          <table className="w-full min-w-[32rem] text-left text-sm">
            <caption className="sr-only">
              Pagos confirmados y total cobrado en bolivianos por método en la
              ventana seleccionada
            </caption>
            <thead className="border-b border-surface text-xs uppercase tracking-wide text-muted">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">
                  Método
                </th>
                <th scope="col" className="px-4 py-3 text-right font-medium">
                  Pagos confirmados
                </th>
                <th scope="col" className="px-4 py-3 text-right font-medium">
                  Total cobrado
                </th>
              </tr>
            </thead>
            <tbody>
              {data.methods.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-4 py-4 text-muted">
                    Sin métodos de pago registrados.
                  </td>
                </tr>
              ) : (
                data.methods.map((row) => (
                  <tr
                    key={row.methodCode}
                    className="border-t border-surface first:border-t-0"
                  >
                    <th scope="row" className="px-4 py-3 font-medium text-text">
                      {paymentMethodLabel(row.methodCode)}
                    </th>
                    <td className="px-4 py-3 text-right tabular-nums text-text">
                      {row.paymentCount}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-text">
                      {formatBob(row.totalBob)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section
        aria-labelledby="admin-payments-products-heading"
        className="space-y-3"
      >
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="space-y-1">
            <h2
              id="admin-payments-products-heading"
              className="text-base font-semibold text-text"
            >
              Productos pagados
            </h2>
            <p className="text-xs text-muted">
              {data.productsTotal} producto
              {data.productsTotal === 1 ? "" : "s"} en la ventana · ingreso,
              costo y ganancia en bolivianos.
            </p>
          </div>
        </div>
        <DataTable
          compact
          compactLimit={data.pageSize}
          data={data.products}
          columns={productColumns}
          getRowId={(row) =>
            `${row.variantId}:${row.methodCode ?? "none"}:${row.productTitle}:${row.variantName}`
          }
          empty={{
            title: "Sin productos pagados",
            body: "Cuando haya pedidos pagados en la ventana aparecerán aquí.",
          }}
          testId="admin-payments-products"
        />
        {pageCount > 1 || data.page > 1 ? (
          <nav
            aria-label="Paginación de productos pagados"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface px-3 py-3 shadow-elevate-sm sm:px-4"
          >
            <p className="text-xs tabular-nums text-muted">
              Página {data.page} de {pageCount}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={data.page <= 1}
                onClick={() => router.push(hrefForPage(data.page - 1))}
                className={ADMIN_SECONDARY_CTA_CLASS}
              >
                Anterior
              </button>
              <button
                type="button"
                disabled={data.page >= pageCount}
                onClick={() => router.push(hrefForPage(data.page + 1))}
                className={ADMIN_SECONDARY_CTA_CLASS}
              >
                Siguiente
              </button>
            </div>
          </nav>
        ) : null}
      </section>
    </main>
  );
}
