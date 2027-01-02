"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useRouter } from "next/navigation";
import { useMemo, type ReactNode } from "react";
import { formatStoreMoney } from "@/lib/currency/money";
import type {
  PaymentSectionDTO,
  PaymentsDashboardDTO,
  PaymentsTableState,
  WalletTopupsSectionDTO,
} from "../application/get-payments-dashboard";
import { ADMIN_PAGE_CLASS } from "../lib/admin-ui";
import { paymentMethodLabel } from "../lib/order-display-labels";
import { formatShortDateTime } from "../lib/payment-config-ui";
import { paymentSectionHref } from "../lib/payment-section-routes";
import {
  paymentsWindowLabel,
  paymentsWindowParams,
} from "../lib/payments-window-ui";
import {
  serializeTableSearchParams,
  type TableUrlState,
} from "../lib/table-search-params";
import { WindowSelector } from "./admin-dashboard-view";
import {
  DataTable,
  type DataTableFacet,
  type DataTableServerPatch,
} from "./data-table";

type PaidProductRow = PaymentsDashboardDTO["products"][number];
type WalletTopupRow = WalletTopupsSectionDTO["items"][number];

const NO_METHOD_LABEL = "Sin método registrado";
const PRIMARY_METHOD_CODES = new Set(["binance_pay", "qr_bob", "wallet"]);

const TOPUP_FACETS: DataTableFacet[] = [
  {
    columnId: "status",
    label: "Estado",
    options: [
      { value: "confirmed", label: "Confirmada" },
      { value: "late_confirmed", label: "Confirmada tardía" },
    ],
  },
];

function topupStatusLabel(status: string): string {
  if (status === "confirmed") return "Confirmada";
  if (status === "late_confirmed") return "Confirmada tardía";
  return status;
}

function formatBob(amount: string): string {
  return formatStoreMoney(amount, "BOB");
}

function methodLabel(methodCode: string | null): string {
  return methodCode === null || methodCode === ""
    ? NO_METHOD_LABEL
    : paymentMethodLabel(methodCode);
}

function tableUrlStateOf(
  table: PaymentsTableState,
  page: number,
): TableUrlState {
  return {
    q: table.q,
    page,
    sort: table.sort,
    dir: table.dir,
    facets: table.facets,
    cols: table.cols,
  };
}

function productColumnsOf(
  showMethodColumn: boolean,
): ColumnDef<PaidProductRow, unknown>[] {
  const productColumn: ColumnDef<PaidProductRow, unknown> = {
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
  };
  const methodColumn: ColumnDef<PaidProductRow, unknown> = {
    id: "methodCode",
    accessorKey: "methodCode",
    header: "Método",
    enableSorting: false,
    meta: { card: "secondary", label: "Método" },
    cell: ({ row }) => <span>{methodLabel(row.original.methodCode)}</span>,
  };
  return [
    productColumn,
    ...(showMethodColumn ? [methodColumn] : []),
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
  ];
}

function topupColumnsOf(): ColumnDef<WalletTopupRow, unknown>[] {
  return [
    {
      id: "confirmedAt",
      accessorKey: "confirmedAt",
      header: "Confirmada",
      meta: { card: "secondary", label: "Confirmada" },
      cell: ({ row }) => (
        <span className="tabular-nums text-muted">
          {formatShortDateTime(row.original.confirmedAt)}
        </span>
      ),
    },
    {
      id: "noteCode",
      accessorKey: "noteCode",
      header: "Código",
      meta: { card: "secondary", label: "Código" },
      cell: ({ row }) => (
        <span className="font-mono text-xs">{row.original.noteCode}</span>
      ),
    },
    {
      id: "baseUsdt",
      accessorKey: "baseUsdt",
      header: "USDT",
      meta: { card: "secondary", label: "USDT" },
      cell: ({ row }) => (
        <span className="tabular-nums">{row.original.baseUsdt} USDT</span>
      ),
    },
    {
      id: "amountBob",
      accessorKey: "amountBob",
      header: "Monto",
      meta: { card: "secondary", label: "Monto" },
      cell: ({ row }) => (
        <span className="tabular-nums">
          {formatBob(row.original.amountBob)}
        </span>
      ),
    },
    {
      id: "status",
      accessorKey: "status",
      header: "Estado",
      meta: { card: "secondary", label: "Estado" },
      cell: ({ row }) => <span>{topupStatusLabel(row.original.status)}</span>,
    },
  ];
}

/**
 * Página propia de un método de pago (`/admin/pagos/<slug>`): muestra solo lo
 * que corresponde a ese método —sus productos pagados con total y paginación
 * filtrable, sus recargas de saldo en Binance Pay y, vía `children`, su
 * configuración.
 */
export function AdminPaymentMethodView({
  data,
  section,
  children,
}: {
  data: PaymentsDashboardDTO;
  section: PaymentSectionDTO;
  children?: ReactNode;
}) {
  const router = useRouter();
  const showMethodColumn = section.key === "other";
  const productColumns = useMemo<ColumnDef<PaidProductRow, unknown>[]>(
    () => productColumnsOf(showMethodColumn),
    [showMethodColumn],
  );
  const topupColumns = useMemo(() => topupColumnsOf(), []);
  const topups = section.key === "binance_pay" ? data.walletTopups : undefined;

  const windowLabel = paymentsWindowLabel(data.days, data.range);

  const productsState = tableUrlStateOf(section.table, section.page);
  const topupsState = topups ? tableUrlStateOf(topups.table, topups.page) : null;

  const baseWithProducts = serializeTableSearchParams(
    productsState,
    paymentsWindowParams(data.days, data.range),
    "",
  );
  const baseWithBoth = topupsState
    ? serializeTableSearchParams(topupsState, baseWithProducts, "rt")
    : baseWithProducts;

  const patchProducts = (patch: DataTableServerPatch) => {
    const next: TableUrlState = {
      ...productsState,
      ...patch,
      facets: patch.facets ?? productsState.facets,
    };
    const params = serializeTableSearchParams(next, baseWithBoth, "");
    router.replace(paymentSectionHref(section.key, params));
  };

  const patchTopups = (patch: DataTableServerPatch) => {
    if (!topupsState) return;
    const next: TableUrlState = {
      ...topupsState,
      ...patch,
      facets: patch.facets ?? topupsState.facets,
    };
    const params = serializeTableSearchParams(next, baseWithBoth, "rt");
    router.replace(paymentSectionHref(section.key, params));
  };

  const productFacets = useMemo<DataTableFacet[]>(() => {
    const facets: DataTableFacet[] = [
      {
        columnId: "cost",
        label: "Costo",
        options: [
          { value: "has", label: "Con costo" },
          { value: "none", label: "Sin costo" },
        ],
      },
    ];
    if (section.key === "other") {
      const otherMethods = data.methods.filter(
        (method) => !PRIMARY_METHOD_CODES.has(method.methodCode),
      );
      facets.push({
        columnId: "method",
        label: "Método",
        options: [
          { value: "none", label: NO_METHOD_LABEL },
          ...otherMethods.map((method) => ({
            value: method.methodCode,
            label: methodLabel(method.methodCode),
          })),
        ],
      });
    }
    return facets;
  }, [section.key, data.methods]);

  const hasProductFilters =
    section.table.q.trim() !== "" ||
    Object.keys(section.table.facets).length > 0;

  return (
    <main
      data-testid={`admin-payments-method-${section.key}`}
      className={ADMIN_PAGE_CLASS}
    >
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
            {section.title}
          </h1>
          <p className="text-sm text-muted">
            {windowLabel} · solo lo de este método: productos pagados con su
            ingreso, costo y ganancia en bolivianos.
          </p>
        </div>
        <div className="flex flex-col items-stretch gap-2 sm:items-end">
          <WindowSelector days={data.days} range={data.range} />
        </div>
      </header>

      <section
        aria-labelledby={`admin-payments-section-${section.key}-heading`}
        data-testid={`admin-payments-section-${section.key}`}
        className="space-y-3 rounded-xl border border-surface bg-bg p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2
              id={`admin-payments-section-${section.key}-heading`}
              className="text-base font-semibold text-text"
            >
              Productos pagados
            </h2>
            <p className="text-xs text-muted">
              {section.productsTotal === 1
                ? "1 producto pagado con este método"
                : `${section.productsTotal} productos pagados con este método`}{" "}
              · ingreso, costo y ganancia en bolivianos.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full border border-surface bg-surface px-3 py-1 tabular-nums text-muted">
              {section.paymentCount === 1
                ? "1 pago confirmado"
                : `${section.paymentCount} pagos confirmados`}
            </span>
            <span className="rounded-full border border-surface bg-surface px-3 py-1 tabular-nums text-text">
              Total cobrado: {formatBob(section.totalBob)}
            </span>
          </div>
        </div>
        <DataTable
          data={section.products}
          columns={productColumns}
          getRowId={(row) =>
            `${section.key}:${row.variantId}:${row.methodCode ?? "none"}:${row.productTitle}:${row.variantName}`
          }
          facets={productFacets}
          server={{
            total: section.productsTotal,
            page: section.page,
            pageSize: section.pageSize,
            q: section.table.q,
            sort: section.table.sort,
            dir: section.table.dir,
            facets: section.table.facets,
            cols: section.table.cols,
            onPatch: patchProducts,
          }}
          empty={{
            title: hasProductFilters
              ? "Sin resultados con estos filtros"
              : `Sin productos pagados con ${section.title}`,
            body: hasProductFilters
              ? "Probá limpiando la búsqueda o los filtros para ver todos los productos de este método."
              : section.key === "other"
                ? "Incluye pedidos pagados sin método registrado u otros métodos; cuando existan aparecerán acá."
                : "Cuando haya pedidos pagados con este método en la ventana aparecerán acá.",
          }}
          testId={`admin-payments-products-${section.key}`}
        />
      </section>

      {topups && topupsState ? (
        <section
          aria-labelledby={`admin-payments-topups-${section.key}-heading`}
          data-testid={`admin-payments-topups-${section.key}`}
          className="space-y-3 rounded-xl border border-surface bg-bg p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2
                id={`admin-payments-topups-${section.key}-heading`}
                className="text-base font-semibold text-text"
              >
                Recargas de saldo
              </h2>
              <p className="text-xs text-muted">
                {topups.count === 1
                  ? "1 recarga de saldo confirmada por Binance en la ventana"
                  : `${topups.count} recargas de saldo confirmadas por Binance en la ventana`}
                .
              </p>
            </div>
            <span className="rounded-full border border-surface bg-surface px-3 py-1 text-xs tabular-nums text-text">
              Total recargado: {formatBob(topups.totalBob)}
            </span>
          </div>
          <DataTable
            data={topups.items}
            columns={topupColumns}
            getRowId={(row) => row.topupId}
            facets={TOPUP_FACETS}
            server={{
              total: topups.itemsTotal,
              page: topups.page,
              pageSize: topups.pageSize,
              q: topups.table.q,
              sort: topups.table.sort,
              dir: topups.table.dir,
              facets: topups.table.facets,
              cols: topups.table.cols,
              onPatch: patchTopups,
            }}
            empty={{
              title:
                topups.table.q.trim() !== "" ||
                Object.keys(topups.table.facets).length > 0
                  ? "Sin recargas con estos filtros"
                  : "Sin recargas de saldo confirmadas en la ventana",
              body:
                topups.table.q.trim() !== "" ||
                Object.keys(topups.table.facets).length > 0
                  ? "Probá limpiando la búsqueda o los filtros de recargas."
                  : "Cuando un cliente recargue saldo por Binance y se confirme, aparecerá acá.",
            }}
            testId={`admin-payments-topups-table-${section.key}`}
          />
        </section>
      ) : null}

      {children}
    </main>
  );
}
