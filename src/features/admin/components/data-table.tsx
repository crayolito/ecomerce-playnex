"use client";

import {
  flexRender,
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type ColumnFiltersState,
  type RowSelectionState,
  type SortingState,
  type VisibilityState,
} from "@tanstack/react-table";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  ADMIN_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_LINK_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import {
  DEFAULT_TABLE_PAGE_SIZE,
} from "../lib/table-search-params";
import { useTableUrlState } from "../lib/use-table-url-state";
import {
  AdminChevronDownIcon,
  AdminColumnsIcon,
  AdminEmptyIcon,
  AdminSearchIcon,
  AdminSortIcon,
} from "./admin-nav-icons";

export type DataTableCardMeta = "primary" | "secondary" | "hidden";

export type DataTableStatus = "ready" | "loading" | "error";

export type DataTableFacet = {
  columnId: string;
  label: string;
  /** Si se omite, se deriva de valores únicos de la columna. */
  options?: { value: string; label: string }[];
};

export type DataTableBulkAction = {
  id: string;
  label: string;
  onAction: (rowIds: string[]) => void;
  tone?: "default" | "danger";
};

export type DataTableEmptyCopy = {
  title: string;
  body: string;
  ctaLabel?: string;
  onCtaClick?: () => void;
};

/** Parche de estado de una tabla en modo servidor (se traduce a la URL). */
export type DataTableServerPatch = Partial<{
  q: string;
  page: number;
  sort: string | null;
  dir: "asc" | "desc";
  facets: Record<string, string[]>;
  cols: string[] | null;
}>;

/**
 * Modo servidor: filtros, orden, facetas, columnas y paginación los calcula
 * el backend a partir de la URL; la tabla solo pinta la página recibida.
 */
export type DataTableServerConfig = {
  total: number;
  page: number;
  pageSize: number;
  q: string;
  sort: string | null;
  dir: "asc" | "desc";
  facets: Record<string, string[]>;
  cols: string[] | null;
  onPatch: (patch: DataTableServerPatch) => void;
};

type DataTableProps<TData> = {
  data: TData[];
  columns: ColumnDef<TData, unknown>[];
  getRowId: (row: TData) => string;
  status?: DataTableStatus;
  empty: DataTableEmptyCopy;
  facets?: DataTableFacet[];
  bulkActions?: DataTableBulkAction[];
  onRowClick?: (row: TData) => void;
  toolbarExtra?: ReactNode;
  /** Dashboard: 5 filas, sin toolbar/selección/paginación/URL. */
  compact?: boolean;
  compactLimit?: number;
  /** Filtros, orden y paginación resueltos en el servidor (URL como fuente). */
  server?: DataTableServerConfig;
  globalFilterFn?: (
    row: { original: TData },
    columnId: string,
    filterValue: string,
  ) => boolean;
  onRetry?: () => void;
  testId?: string;
};

declare module "@tanstack/react-table" {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData, TValue> {
    card?: DataTableCardMeta;
    label?: string;
  }
}

function defaultGlobalFilter<TData>(
  row: { original: TData },
  _columnId: string,
  filterValue: string,
): boolean {
  const q = filterValue.trim().toLowerCase();
  if (!q) return true;
  return JSON.stringify(row.original).toLowerCase().includes(q);
}

function SelectAllCheckbox({
  checked,
  indeterminate,
  onChange,
}: {
  checked: boolean;
  indeterminate: boolean;
  onChange: (event: unknown) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) {
      ref.current.indeterminate = indeterminate;
    }
  }, [indeterminate]);

  return (
    <span className="inline-flex min-h-11 min-w-11 items-center justify-center">
      <input
        ref={ref}
        type="checkbox"
        aria-label="Seleccionar todas las filas"
        checked={checked}
        onChange={onChange}
        className="h-4 w-4 rounded border-surface accent-[var(--color-action)]"
      />
    </span>
  );
}

function RowSelectCheckbox({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (event: unknown) => void;
}) {
  return (
    <span className="inline-flex min-h-11 min-w-11 items-center justify-center">
      <input
        type="checkbox"
        aria-label="Seleccionar fila"
        checked={checked}
        onChange={onChange}
        onClick={(e) => e.stopPropagation()}
        className="h-4 w-4 rounded border-surface accent-[var(--color-action)]"
      />
    </span>
  );
}

function pageNumbers(pageIndex: number, pageCount: number): number[] {
  if (pageCount <= 7) {
    return Array.from({ length: pageCount }, (_, i) => i);
  }
  const current = pageIndex;
  const set = new Set<number>([0, pageCount - 1, current]);
  for (let d = 1; d <= 2; d += 1) {
    if (current - d >= 0) set.add(current - d);
    if (current + d < pageCount) set.add(current + d);
  }
  return [...set].sort((a, b) => a - b);
}

export function DataTable<TData>({
  data,
  columns,
  getRowId,
  status = "ready",
  empty,
  facets = [],
  bulkActions = [],
  onRowClick,
  toolbarExtra,
  compact = false,
  compactLimit = 5,
  server,
  globalFilterFn,
  onRetry,
  testId = "admin-data-table",
}: DataTableProps<TData>) {
  if (server) {
    return (
      <ServerTable
        data={data}
        columns={columns}
        getRowId={getRowId}
        status={status}
        empty={empty}
        facets={facets}
        onRowClick={onRowClick}
        onRetry={onRetry}
        server={server}
        testId={testId}
      />
    );
  }

  if (compact) {
    return (
      <CompactTable
        data={data}
        columns={columns}
        getRowId={getRowId}
        status={status}
        empty={empty}
        onRowClick={onRowClick}
        compactLimit={compactLimit}
        onRetry={onRetry}
        testId={testId}
      />
    );
  }

  return (
    <FullTable
      data={data}
      columns={columns}
      getRowId={getRowId}
      status={status}
      empty={empty}
      facets={facets}
      bulkActions={bulkActions}
      onRowClick={onRowClick}
      toolbarExtra={toolbarExtra}
      globalFilterFn={globalFilterFn}
      onRetry={onRetry}
      testId={testId}
    />
  );
}

type SharedProps<TData> = {
  data: TData[];
  columns: ColumnDef<TData, unknown>[];
  getRowId: (row: TData) => string;
  status: DataTableStatus;
  empty: DataTableEmptyCopy;
  onRowClick?: (row: TData) => void;
  onRetry?: () => void;
  testId: string;
};

function CompactTable<TData>({
  data,
  columns,
  getRowId,
  status,
  empty,
  onRowClick,
  compactLimit,
  onRetry,
  testId,
}: SharedProps<TData> & { compactLimit: number }) {
  const rows = useMemo(() => data.slice(0, compactLimit), [data, compactLimit]);

  const table = useReactTable({
    data: rows,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => getRowId(row),
  });

  return (
    <div data-testid={testId} className="space-y-3">
      <StatusBlock
        status={status}
        empty={empty}
        hasRows={rows.length > 0}
        onRetry={onRetry}
        skeletonRows={compactLimit}
      />
      {status === "ready" && rows.length > 0 ? (
        <>
          <DesktopTableBody table={table} onRowClick={onRowClick} selectable={false} />
          <MobileCards table={table} onRowClick={onRowClick} selectable={false} />
        </>
      ) : null}
    </div>
  );
}

function FullTable<TData>({
  data,
  columns,
  getRowId,
  status,
  empty,
  facets,
  bulkActions,
  onRowClick,
  toolbarExtra,
  globalFilterFn,
  onRetry,
  testId,
}: SharedProps<TData> & {
  facets: DataTableFacet[];
  bulkActions: DataTableBulkAction[];
  toolbarExtra?: ReactNode;
  globalFilterFn?: DataTableProps<TData>["globalFilterFn"];
}) {
  /**
   * useSearchParams en SSR puede devolver vacío y en cliente la query real
   * (p. ej. ?q=Streaming) → mismatch de hidratación. Montamos la tabla
   * filtrada solo en cliente (useSyncExternalStore: false en SSR, true en client).
   */
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  if (!mounted) {
    return (
      <div data-testid={testId} className="space-y-3">
        <StatusBlock
          status="loading"
          empty={empty}
          hasRows={false}
          onRetry={onRetry}
          skeletonRows={DEFAULT_TABLE_PAGE_SIZE}
        />
      </div>
    );
  }

  return (
    <FullTableMounted
      data={data}
      columns={columns}
      getRowId={getRowId}
      status={status}
      empty={empty}
      facets={facets}
      bulkActions={bulkActions}
      onRowClick={onRowClick}
      toolbarExtra={toolbarExtra}
      globalFilterFn={globalFilterFn}
      onRetry={onRetry}
      testId={testId}
    />
  );
}

function FullTableMounted<TData>({
  data,
  columns,
  getRowId,
  status,
  empty,
  facets,
  bulkActions,
  onRowClick,
  toolbarExtra,
  globalFilterFn,
  onRetry,
  testId,
}: SharedProps<TData> & {
  facets: DataTableFacet[];
  bulkActions: DataTableBulkAction[];
  toolbarExtra?: ReactNode;
  globalFilterFn?: DataTableProps<TData>["globalFilterFn"];
}) {
  const { state: url, setState: setUrl } = useTableUrlState();
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [openFacet, setOpenFacet] = useState<string | null>(null);
  const [colsOpen, setColsOpen] = useState(false);

  const sorting: SortingState = useMemo(
    () =>
      url.sort
        ? [{ id: url.sort, desc: url.dir === "desc" }]
        : [],
    [url.sort, url.dir],
  );

  const columnFilters: ColumnFiltersState = useMemo(
    () =>
      Object.entries(url.facets).map(([id, values]) => ({
        id,
        value: values,
      })),
    [url.facets],
  );

  const columnVisibility: VisibilityState = useMemo(() => {
    if (!url.cols) return {};
    const visible = new Set(url.cols);
    const visibility: VisibilityState = {};
    for (const col of columns) {
      const id = col.id ?? ("accessorKey" in col ? String(col.accessorKey) : undefined);
      if (!id || id === "select") continue;
      visibility[id] = visible.has(id);
    }
    return visibility;
  }, [url.cols, columns]);

  const selectionColumn: ColumnDef<TData, unknown> = useMemo(
    () => ({
      id: "select",
      enableSorting: false,
      enableHiding: false,
      meta: { card: "hidden", label: "Selección" },
      header: ({ table }) => (
        <SelectAllCheckbox
          checked={table.getIsAllPageRowsSelected()}
          indeterminate={table.getIsSomePageRowsSelected()}
          onChange={table.getToggleAllPageRowsSelectedHandler()}
        />
      ),
      cell: ({ row }) => (
        <RowSelectCheckbox
          checked={row.getIsSelected()}
          onChange={row.getToggleSelectedHandler()}
        />
      ),
    }),
    [],
  );

  const allColumns = useMemo(
    () => [selectionColumn, ...columns],
    [selectionColumn, columns],
  );

  const table = useReactTable({
    data,
    columns: allColumns,
    state: {
      sorting,
      columnFilters,
      columnVisibility,
      rowSelection,
      globalFilter: url.q,
      pagination: {
        pageIndex: Math.max(0, url.page - 1),
        pageSize: DEFAULT_TABLE_PAGE_SIZE,
      },
    },
    enableRowSelection: true,
    onRowSelectionChange: setRowSelection,
    onSortingChange: (updater) => {
      const next =
        typeof updater === "function" ? updater(sorting) : updater;
      const first = next[0];
      if (!first) {
        setUrl({ sort: null, dir: "asc", page: 1 });
        return;
      }
      setUrl({
        sort: first.id,
        dir: first.desc ? "desc" : "asc",
        page: 1,
      });
    },
    onColumnFiltersChange: (updater) => {
      const next =
        typeof updater === "function" ? updater(columnFilters) : updater;
      const facetsNext: Record<string, string[]> = {};
      for (const filter of next) {
        const values = Array.isArray(filter.value)
          ? (filter.value as string[])
          : [];
        if (values.length > 0) {
          facetsNext[filter.id] = values;
        }
      }
      setUrl({ facets: facetsNext, page: 1 });
    },
    onColumnVisibilityChange: (updater) => {
      const next =
        typeof updater === "function" ? updater(columnVisibility) : updater;
      const ids = allColumns
        .map((c) => c.id ?? ("accessorKey" in c ? String(c.accessorKey) : null))
        .filter((id): id is string => Boolean(id) && id !== "select");
      const visible = ids.filter((id) => next[id] !== false);
      setUrl({ cols: visible });
    },
    onGlobalFilterChange: (value) => {
      setUrl({ q: String(value ?? ""), page: 1 });
    },
    onPaginationChange: (updater) => {
      const current = {
        pageIndex: Math.max(0, url.page - 1),
        pageSize: DEFAULT_TABLE_PAGE_SIZE,
      };
      const next = typeof updater === "function" ? updater(current) : updater;
      setUrl({ page: next.pageIndex + 1 });
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getRowId: (row) => getRowId(row),
    globalFilterFn: (row, columnId, filterValue) =>
      (globalFilterFn ?? defaultGlobalFilter)(row, columnId, String(filterValue)),
  });

  const selectedIds = Object.keys(rowSelection).filter(
    (id) => rowSelection[id],
  );
  const pageCount = table.getPageCount();
  const filteredCount = table.getFilteredRowModel().rows.length;

  return (
    <div data-testid={testId} className="space-y-3">
      <div className="flex flex-col gap-3 rounded-xl bg-surface p-3 shadow-elevate-sm sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Buscar</span>
            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted">
              <AdminSearchIcon className="h-4 w-4" />
            </span>
            <input
              type="search"
              value={url.q}
              onChange={(e) => setUrl({ q: e.target.value, page: 1 })}
              placeholder="Buscar…"
              className={`${ADMIN_INPUT_CLASS} pl-10`}
            />
          </label>

          <div className="flex flex-wrap items-center gap-2">
            {facets.map((facet) => {
              const col = table.getColumn(facet.columnId);
              if (!col) return null;
              const selected = (url.facets[facet.columnId] ?? []) as string[];
              const unique = col.getFacetedUniqueValues();
              const options =
                facet.options ??
                [...unique.keys()].map((value) => ({
                  value: String(value),
                  label: String(value),
                }));

              return (
                <div key={facet.columnId} className="relative">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenFacet((cur) =>
                        cur === facet.columnId ? null : facet.columnId,
                      )
                    }
                    className={ADMIN_SECONDARY_CTA_CLASS}
                  >
                    {facet.label}
                    {selected.length > 0 ? ` (${selected.length})` : ""}
                    <AdminChevronDownIcon className="ml-1.5 h-4 w-4" />
                  </button>
                  {openFacet === facet.columnId ? (
                    <div className="absolute left-0 z-30 mt-2 w-56 max-w-[calc(100vw-2rem)] rounded-lg border border-surface bg-bg p-2 shadow-elevate-md">
                      <ul className="max-h-56 space-y-1 overflow-y-auto">
                        {options.map((opt) => {
                          const checked = selected.includes(opt.value);
                          return (
                            <li key={opt.value}>
                              <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 text-sm text-text hover:bg-surface">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => {
                                    const next = checked
                                      ? selected.filter((v) => v !== opt.value)
                                      : [...selected, opt.value];
                                    setUrl({
                                      facets: {
                                        ...url.facets,
                                        [facet.columnId]: next,
                                      },
                                      page: 1,
                                    });
                                  }}
                                  className="h-4 w-4 accent-[var(--color-action)]"
                                />
                                <span className="min-w-0 truncate">
                                  {opt.label}
                                </span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}
                </div>
              );
            })}

            <div className="relative">
              <button
                type="button"
                onClick={() => setColsOpen((v) => !v)}
                className={ADMIN_SECONDARY_CTA_CLASS}
              >
                <AdminColumnsIcon className="mr-1.5 h-4 w-4" />
                Columnas
              </button>
              {colsOpen ? (
                <div className="absolute left-0 z-30 mt-2 w-56 max-w-[calc(100vw-2rem)] rounded-lg border border-surface bg-bg p-2 shadow-elevate-md md:left-auto md:right-0">
                  <ul className="max-h-56 space-y-1 overflow-y-auto">
                    {table
                      .getAllLeafColumns()
                      .filter((col) => col.id !== "select" && col.getCanHide())
                      .map((col) => (
                        <li key={col.id}>
                          <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 text-sm text-text hover:bg-surface">
                            <input
                              type="checkbox"
                              checked={col.getIsVisible()}
                              onChange={col.getToggleVisibilityHandler()}
                              className="h-4 w-4 accent-[var(--color-action)]"
                            />
                            <span className="min-w-0 truncate">
                              {col.columnDef.meta?.label ?? col.id}
                            </span>
                          </label>
                        </li>
                      ))}
                  </ul>
                </div>
              ) : null}
            </div>

            {toolbarExtra}
          </div>
        </div>

        {selectedIds.length > 0 && bulkActions.length > 0 ? (
          <div
            data-testid="admin-bulk-bar"
            className="flex flex-wrap items-center gap-2 rounded-lg border border-surface bg-bg px-3 py-2"
          >
            <p className="text-sm text-muted">
              {selectedIds.length} seleccionado
              {selectedIds.length === 1 ? "" : "s"}
            </p>
            {bulkActions.map((action) => (
              <button
                key={action.id}
                type="button"
                onClick={() => {
                  action.onAction(selectedIds);
                  setRowSelection({});
                }}
                className={
                  action.tone === "danger"
                    ? "inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-medium text-danger transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                    : ADMIN_SECONDARY_CTA_CLASS
                }
              >
                {action.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <StatusBlock
        status={status}
        empty={empty}
        hasRows={filteredCount > 0}
        onRetry={onRetry}
        skeletonRows={DEFAULT_TABLE_PAGE_SIZE}
      />

      {status === "ready" && filteredCount > 0 ? (
        <>
          <DesktopTableBody
            table={table}
            onRowClick={onRowClick}
            selectable
          />
          <MobileCards table={table} onRowClick={onRowClick} selectable />

          <div className="flex flex-col gap-3 rounded-xl bg-surface px-3 py-3 shadow-elevate-sm sm:flex-row sm:items-center sm:justify-between sm:px-4">
            <p className="text-xs text-muted tabular-nums">
              {`${filteredCount} resultado${filteredCount === 1 ? "" : "s"} · página ${url.page} de ${Math.max(pageCount, 1)}`}
            </p>
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                disabled={!table.getCanPreviousPage()}
                onClick={() => table.previousPage()}
                className={ADMIN_SECONDARY_CTA_CLASS}
              >
                Anterior
              </button>
              {pageNumbers(url.page - 1, pageCount).map((idx, i, arr) => {
                const prev = arr[i - 1];
                const showEllipsis = prev != null && idx - prev > 1;
                return (
                  <span key={idx} className="inline-flex items-center gap-1">
                    {showEllipsis ? (
                      <span className="px-1 text-muted">…</span>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setUrl({ page: idx + 1 })}
                      aria-current={url.page === idx + 1 ? "page" : undefined}
                      className={[
                        "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
                        url.page === idx + 1
                          ? "bg-action text-text"
                          : "text-muted hover:bg-bg hover:text-text",
                      ].join(" ")}
                    >
                      {idx + 1}
                    </button>
                  </span>
                );
              })}
              <button
                type="button"
                disabled={!table.getCanNextPage()}
                onClick={() => table.nextPage()}
                className={ADMIN_SECONDARY_CTA_CLASS}
              >
                Siguiente
              </button>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

function ServerTable<TData>({
  data,
  columns,
  getRowId,
  status,
  empty,
  facets,
  onRowClick,
  onRetry,
  server,
  testId,
}: SharedProps<TData> & {
  facets: DataTableFacet[];
  server: DataTableServerConfig;
}) {
  const [openFacet, setOpenFacet] = useState<string | null>(null);
  const [colsOpen, setColsOpen] = useState(false);

  const sorting: SortingState = useMemo(
    () => (server.sort ? [{ id: server.sort, desc: server.dir === "desc" }] : []),
    [server.sort, server.dir],
  );

  const columnVisibility: VisibilityState = useMemo(() => {
    if (!server.cols) return {};
    const visible = new Set(server.cols);
    const visibility: VisibilityState = {};
    for (const col of columns) {
      const id = col.id ?? ("accessorKey" in col ? String(col.accessorKey) : null);
      if (!id) continue;
      visibility[id] = visible.has(id);
    }
    return visibility;
  }, [server.cols, columns]);

  const pageCount = Math.max(1, Math.ceil(server.total / server.pageSize));

  const table = useReactTable({
    data,
    columns,
    state: {
      sorting,
      columnVisibility,
      pagination: {
        pageIndex: Math.max(0, server.page - 1),
        pageSize: server.pageSize,
      },
    },
    manualSorting: true,
    manualFiltering: true,
    manualPagination: true,
    pageCount,
    onSortingChange: (updater) => {
      const next = typeof updater === "function" ? updater(sorting) : updater;
      const first = next[0];
      if (!first) {
        server.onPatch({ sort: null, dir: "asc", page: 1 });
        return;
      }
      server.onPatch({
        sort: first.id,
        dir: first.desc ? "desc" : "asc",
        page: 1,
      });
    },
    onColumnVisibilityChange: (updater) => {
      const next =
        typeof updater === "function" ? updater(columnVisibility) : updater;
      const ids = columns
        .map((c) => c.id ?? ("accessorKey" in c ? String(c.accessorKey) : null))
        .filter((id): id is string => Boolean(id));
      const visible = ids.filter((id) => next[id] !== false);
      server.onPatch({ cols: visible.length === ids.length ? null : visible });
    },
    onPaginationChange: (updater) => {
      const current = {
        pageIndex: Math.max(0, server.page - 1),
        pageSize: server.pageSize,
      };
      const next = typeof updater === "function" ? updater(current) : updater;
      server.onPatch({ page: next.pageIndex + 1 });
    },
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => getRowId(row),
  });

  const hasActiveFilters =
    server.q.trim() !== "" || Object.keys(server.facets).length > 0;

  return (
    <div data-testid={testId} className="space-y-3">
      <div className="flex flex-col gap-3 rounded-xl bg-surface p-3 shadow-elevate-sm sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Buscar</span>
            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted">
              <AdminSearchIcon className="h-4 w-4" />
            </span>
            <input
              type="search"
              value={server.q}
              onChange={(event) =>
                server.onPatch({ q: event.target.value, page: 1 })
              }
              placeholder="Buscar…"
              className={`${ADMIN_INPUT_CLASS} pl-10`}
            />
          </label>

          <div className="flex flex-wrap items-center gap-2">
            {facets.map((facet) => {
              const selected = server.facets[facet.columnId] ?? [];
              const options = facet.options ?? [];
              return (
                <div key={facet.columnId} className="relative">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenFacet((cur) =>
                        cur === facet.columnId ? null : facet.columnId,
                      )
                    }
                    className={ADMIN_SECONDARY_CTA_CLASS}
                  >
                    {facet.label}
                    {selected.length > 0 ? ` (${selected.length})` : ""}
                    <AdminChevronDownIcon className="ml-1.5 h-4 w-4" />
                  </button>
                  {openFacet === facet.columnId ? (
                    <div className="absolute left-0 z-30 mt-2 w-56 max-w-[calc(100vw-2rem)] rounded-lg border border-surface bg-bg p-2 shadow-elevate-md">
                      <ul className="max-h-56 space-y-1 overflow-y-auto">
                        {options.map((opt) => {
                          const checked = selected.includes(opt.value);
                          return (
                            <li key={opt.value}>
                              <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 text-sm text-text hover:bg-surface">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => {
                                    const next = checked
                                      ? selected.filter((v) => v !== opt.value)
                                      : [...selected, opt.value];
                                    server.onPatch({
                                      facets: {
                                        ...server.facets,
                                        [facet.columnId]: next,
                                      },
                                      page: 1,
                                    });
                                  }}
                                  className="h-4 w-4 accent-[var(--color-action)]"
                                />
                                <span className="min-w-0 truncate">
                                  {opt.label}
                                </span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}
                </div>
              );
            })}

            <div className="relative">
              <button
                type="button"
                onClick={() => setColsOpen((v) => !v)}
                className={ADMIN_SECONDARY_CTA_CLASS}
              >
                <AdminColumnsIcon className="mr-1.5 h-4 w-4" />
                Columnas
              </button>
              {colsOpen ? (
                <div className="absolute left-0 z-30 mt-2 w-56 max-w-[calc(100vw-2rem)] rounded-lg border border-surface bg-bg p-2 shadow-elevate-md md:left-auto md:right-0">
                  <ul className="max-h-56 space-y-1 overflow-y-auto">
                    {table
                      .getAllLeafColumns()
                      .map((col) => (
                        <li key={col.id}>
                          <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 text-sm text-text hover:bg-surface">
                            <input
                              type="checkbox"
                              checked={col.getIsVisible()}
                              onChange={col.getToggleVisibilityHandler()}
                              className="h-4 w-4 accent-[var(--color-action)]"
                            />
                            <span className="min-w-0 truncate">
                              {col.columnDef.meta?.label ?? col.id}
                            </span>
                          </label>
                        </li>
                      ))}
                  </ul>
                </div>
              ) : null}
            </div>

            {hasActiveFilters ? (
              <button
                type="button"
                onClick={() => server.onPatch({ q: "", facets: {}, page: 1 })}
                className={ADMIN_SECONDARY_CTA_CLASS}
              >
                Limpiar filtros
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <StatusBlock
        status={status}
        empty={empty}
        hasRows={server.total > 0}
        onRetry={onRetry}
        skeletonRows={server.pageSize}
      />

      {status === "ready" && server.total > 0 ? (
        <>
          <DesktopTableBody table={table} onRowClick={onRowClick} selectable={false} />
          <MobileCards table={table} onRowClick={onRowClick} selectable={false} />

          <nav
            aria-label="Paginación de la tabla"
            className="flex flex-col gap-3 rounded-xl bg-surface px-3 py-3 shadow-elevate-sm sm:flex-row sm:items-center sm:justify-between sm:px-4"
          >
            <p className="text-xs text-muted tabular-nums">
              {`${server.total} resultado${server.total === 1 ? "" : "s"} · página ${server.page} de ${pageCount}`}
            </p>
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                disabled={server.page <= 1}
                onClick={() => server.onPatch({ page: server.page - 1 })}
                className={ADMIN_SECONDARY_CTA_CLASS}
              >
                Anterior
              </button>
              {pageNumbers(server.page - 1, pageCount).map((idx, i, arr) => {
                const prev = arr[i - 1];
                const showEllipsis = prev != null && idx - prev > 1;
                return (
                  <span key={idx} className="inline-flex items-center gap-1">
                    {showEllipsis ? (
                      <span className="px-1 text-muted">…</span>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => server.onPatch({ page: idx + 1 })}
                      aria-current={server.page === idx + 1 ? "page" : undefined}
                      className={[
                        "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
                        server.page === idx + 1
                          ? "bg-action text-text"
                          : "text-muted hover:bg-bg hover:text-text",
                      ].join(" ")}
                    >
                      {idx + 1}
                    </button>
                  </span>
                );
              })}
              <button
                type="button"
                disabled={server.page >= pageCount}
                onClick={() => server.onPatch({ page: server.page + 1 })}
                className={ADMIN_SECONDARY_CTA_CLASS}
              >
                Siguiente
              </button>
            </div>
          </nav>
        </>
      ) : null}
    </div>
  );
}

function StatusBlock({
  status,
  empty,
  hasRows,
  onRetry,
  skeletonRows,
}: {
  status: DataTableStatus;
  empty: DataTableEmptyCopy;
  hasRows: boolean;
  onRetry?: () => void;
  skeletonRows: number;
}) {
  if (status === "loading") {
    return (
      <div
        data-testid="admin-table-loading"
        className="space-y-2 rounded-xl bg-surface p-3 shadow-elevate-sm"
        aria-busy="true"
        aria-label="Cargando tabla"
      >
        {Array.from({ length: Math.min(skeletonRows, 6) }, (_, i) => (
          <div
            key={i}
            className="h-11 animate-pulse rounded-lg bg-bg"
          />
        ))}
      </div>
    );
  }

  if (status === "error") {
    return (
      <div
        role="alert"
        data-testid="admin-table-error"
        className="flex flex-col items-center justify-center gap-3 rounded-xl bg-surface px-5 py-10 text-center shadow-elevate-sm"
      >
        <p className="text-base font-semibold text-text">
          No se pudo cargar la tabla
        </p>
        <p className="max-w-md text-sm text-muted">
          Hubo un error al obtener los datos. Podés reintentar.
        </p>
        {onRetry ? (
          <button type="button" onClick={onRetry} className={ADMIN_CTA_CLASS}>
            Reintentar
          </button>
        ) : null}
      </div>
    );
  }

  if (!hasRows) {
    return (
      <div
        role="status"
        data-testid="admin-table-empty"
        className="flex flex-col items-center justify-center rounded-xl bg-surface px-5 py-10 text-center shadow-elevate-sm"
      >
        <div className="flex h-20 w-20 items-center justify-center text-muted">
          <AdminEmptyIcon className="h-8 w-8" />
        </div>
        <p className="mt-3 text-base font-semibold text-text">{empty.title}</p>
        <p className="mt-1.5 max-w-md text-sm text-muted">{empty.body}</p>
        {empty.ctaLabel && empty.onCtaClick ? (
          <button
            type="button"
            onClick={empty.onCtaClick}
            className={`${ADMIN_CTA_CLASS} mt-5`}
          >
            {empty.ctaLabel}
          </button>
        ) : null}
      </div>
    );
  }

  return null;
}

function DesktopTableBody<TData>({
  table,
  onRowClick,
  selectable,
}: {
  table: ReturnType<typeof useReactTable<TData>>;
  onRowClick?: (row: TData) => void;
  selectable: boolean;
}) {
  return (
    <div className="hidden overflow-x-auto rounded-xl bg-surface shadow-elevate-sm md:block">
      <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
        <thead className="border-b border-surface bg-bg/40">
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id}>
              {hg.headers.map((header) => {
                const canSort = header.column.getCanSort();
                return (
                  <th
                    key={header.id}
                    scope="col"
                    className="px-3 py-3 text-xs font-medium uppercase tracking-wide text-muted"
                  >
                    {header.isPlaceholder ? null : canSort ? (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1.5 text-muted transition-[color,filter] duration-150 ease-out hover:text-text hover:brightness-125"
                        onClick={header.column.getToggleSortingHandler()}
                      >
                        {flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )}
                        <AdminSortIcon className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      flexRender(
                        header.column.columnDef.header,
                        header.getContext(),
                      )
                    )}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr
              key={row.id}
              data-selected={row.getIsSelected() || undefined}
              onClick={() => onRowClick?.(row.original)}
              className={[
                "border-b border-surface/80 last:border-0",
                onRowClick
                  ? "cursor-pointer transition-[filter,background-color] duration-150 ease-out hover:bg-bg/50"
                  : "",
              ].join(" ")}
            >
              {row.getVisibleCells().map((cell) => (
                <td key={cell.id} className="px-3 py-3 align-middle text-text">
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!selectable ? null : null}
    </div>
  );
}

function MobileCards<TData>({
  table,
  onRowClick,
  selectable,
}: {
  table: ReturnType<typeof useReactTable<TData>>;
  onRowClick?: (row: TData) => void;
  selectable: boolean;
}) {
  return (
    <ul className="flex flex-col gap-3 md:hidden">
      {table.getRowModel().rows.map((row) => {
        const cells = row.getVisibleCells().filter((cell) => {
          const meta = cell.column.columnDef.meta?.card;
          return meta !== "hidden" && cell.column.id !== "select";
        });
        const primary = cells.filter(
          (c) => c.column.columnDef.meta?.card === "primary",
        );
        const secondary = cells.filter(
          (c) => c.column.columnDef.meta?.card !== "primary",
        );
        const selectCell = selectable
          ? row.getVisibleCells().find((c) => c.column.id === "select")
          : undefined;

        return (
          <li key={row.id}>
            <article
              onClick={() => onRowClick?.(row.original)}
              className={[
                "elevate-interactive rounded-xl bg-surface p-4",
                onRowClick ? "cursor-pointer" : "",
              ].join(" ")}
            >
              <div className="flex items-start gap-3">
                {selectCell ? (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="pt-0.5"
                  >
                    {flexRender(
                      selectCell.column.columnDef.cell,
                      selectCell.getContext(),
                    )}
                  </div>
                ) : null}
                <div className="min-w-0 flex-1 space-y-2">
                  {(primary.length > 0 ? primary : cells.slice(0, 1)).map(
                    (cell) => (
                      <div
                        key={cell.id}
                        className="text-sm font-semibold text-text"
                      >
                        {flexRender(
                          cell.column.columnDef.cell,
                          cell.getContext(),
                        )}
                      </div>
                    ),
                  )}
                  <dl className="grid grid-cols-1 gap-1.5">
                    {(primary.length > 0 ? secondary : cells.slice(1)).map(
                      (cell) => (
                        <div
                          key={cell.id}
                          className="flex items-baseline justify-between gap-3 text-sm"
                        >
                          <dt className="shrink-0 text-xs uppercase tracking-wide text-muted">
                            {cell.column.columnDef.meta?.label ?? cell.column.id}
                          </dt>
                          <dd className="min-w-0 truncate text-right text-text">
                            {flexRender(
                              cell.column.columnDef.cell,
                              cell.getContext(),
                            )}
                          </dd>
                        </div>
                      ),
                    )}
                  </dl>
                  {onRowClick ? (
                    <p className={`${ADMIN_LINK_CLASS} pt-1`}>Ver detalle</p>
                  ) : null}
                </div>
              </div>
            </article>
          </li>
        );
      })}
    </ul>
  );
}
