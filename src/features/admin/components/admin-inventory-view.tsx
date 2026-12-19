"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "@/components/toast";
import { importStockAction } from "../actions/import-stock";
import { listInventoryAction } from "../actions/inventory";
import type {
  InventoryDTO,
  InventoryVariantDTO,
  InventoryVariantOptionDTO,
} from "../application/list-inventory";
import {
  ADMIN_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_LINK_CLASS,
  ADMIN_PAGE_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import { ConfigAlert } from "./admin-config-cards";
import { AdminImportModal, type ImportSubmitInput } from "./admin-import-modal";
import { AdminStockUnitsModal } from "./admin-stock-units-modal";
import { DataTable } from "./data-table";

const PAGE_LIMIT = 50;
const SEARCH_DEBOUNCE_MS = 300;

/**
 * AC-INV-10/11 — inventario real de variantes `own_stock`: conteos por estado,
 * umbral de stock bajo desde `store_settings` y paginación keyset ("cargar más").
 * Importa códigos contra el endpoint real y refleja los rechazos por fila.
 */
export function AdminInventoryView({
  initial,
  variantOptions,
}: {
  initial: InventoryDTO;
  /** Catálogo completo `own_stock` (servidor), no la página cargada. */
  variantOptions: InventoryVariantOptionDTO[];
}) {
  const [rows, setRows] = useState<InventoryVariantDTO[]>(initial.items);
  const [nextCursor, setNextCursor] = useState<string | null>(initial.nextCursor);
  const [loadError, setLoadError] = useState<{ code: string; correlationId: string } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [unitsFor, setUnitsFor] = useState<{ variantId: string; label: string } | null>(null);
  const [isPending, startTransition] = useTransition();
  const searchTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (searchTimer.current !== null) window.clearTimeout(searchTimer.current);
    },
    [],
  );

  const columns = useMemo<ColumnDef<InventoryVariantDTO, unknown>[]>(
    () => [
      {
        id: "productTitle",
        accessorKey: "productTitle",
        header: "Producto",
        meta: { card: "primary", label: "Producto" },
        cell: ({ row }) => <span className="font-medium">{row.original.productTitle}</span>,
      },
      {
        id: "variantName",
        accessorKey: "variantName",
        header: "Variante",
        meta: { card: "secondary", label: "Variante" },
      },
      {
        id: "available",
        accessorKey: "available",
        header: "Disponibles",
        meta: { card: "secondary", label: "Disponibles" },
        cell: ({ row }) => {
          const { available, isLowStock } = row.original;
          const color = available === 0 ? "text-danger" : isLowStock ? "text-warning" : "text-text";
          return (
            <span className={`font-medium tabular-nums ${color}`}>
              {available}
              {isLowStock ? <span className="sr-only"> (stock bajo)</span> : null}
            </span>
          );
        },
      },
      {
        id: "reserved",
        accessorKey: "reserved",
        header: "Reservados",
        meta: { card: "hidden", label: "Reservados" },
        cell: ({ row }) => <span className="tabular-nums text-muted">{row.original.reserved}</span>,
      },
      {
        id: "delivered",
        accessorKey: "delivered",
        header: "Entregados",
        meta: { card: "secondary", label: "Entregados" },
        cell: ({ row }) => <span className="tabular-nums text-muted">{row.original.delivered}</span>,
      },
      {
        id: "units",
        header: "Unidades",
        meta: { card: "secondary", label: "Unidades" },
        cell: ({ row }) => (
          <button
            type="button"
            className={ADMIN_LINK_CLASS}
            onClick={() =>
              setUnitsFor({
                variantId: row.original.variantId,
                label: `${row.original.productTitle} · ${row.original.variantName}`,
              })
            }
            data-testid={`admin-inventory-units-${row.original.variantId}`}
          >
            Ver unidades
          </button>
        ),
      },
      {
        id: "void",
        accessorKey: "void",
        header: "Anulados",
        meta: { card: "hidden", label: "Anulados" },
        cell: ({ row }) => <span className="tabular-nums text-muted">{row.original.void}</span>,
      },
    ],
    [],
  );

  /**
   * Búsqueda y paginación SIEMPRE en servidor (AC-INV-10): filtrar en cliente
   * sobre la página cargada esconde variantes que están en la página 2.
   */
  const fetchPage = useCallback(
    (options: { q: string; cursor?: string | null; append: boolean }) => {
      startTransition(async () => {
        const result = await listInventoryAction({
          ...(options.q ? { q: options.q } : {}),
          ...(options.cursor ? { cursor: options.cursor } : {}),
          limit: PAGE_LIMIT,
        });
        if (!result.ok) {
          setLoadError(result.error);
          return;
        }
        setLoadError(null);
        setRows((current) => {
          if (!options.append) return result.data.items;
          const seen = new Set(current.map((row) => row.variantId));
          return [...current, ...result.data.items.filter((row) => !seen.has(row.variantId))];
        });
        setNextCursor(result.data.nextCursor);
      });
    },
    [],
  );

  const loadPage = useCallback(
    (cursor: string | null) => fetchPage({ q: query.trim(), cursor, append: true }),
    [fetchPage, query],
  );

  const reload = useCallback(
    () => fetchPage({ q: query.trim(), append: false }),
    [fetchPage, query],
  );

  function onQueryChange(value: string) {
    setQuery(value);
    if (searchTimer.current !== null) window.clearTimeout(searchTimer.current);
    searchTimer.current = window.setTimeout(() => {
      searchTimer.current = null;
      fetchPage({ q: value.trim(), append: false });
    }, SEARCH_DEBOUNCE_MS);
  }

  async function handleImport(input: ImportSubmitInput) {
    const result = await importStockAction(input);
    if (result.ok) {
      toast.success(
        `Importación: ${result.data.valid} de ${result.data.total} unidades guardadas`,
      );
      reload();
    }
    return result;
  }

  return (
    <main data-testid="admin-inventory" className={ADMIN_PAGE_CLASS}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
            Inventario de unidades
          </h1>
          <p className="text-sm text-muted">
            Stock bajo según el umbral configurado, en ámbar; sin stock en rojo.
          </p>
        </div>
        <button type="button" onClick={() => setImportOpen(true)} className={ADMIN_CTA_CLASS}>
          Importar unidades
        </button>
      </header>

      {loadError ? (
        <ConfigAlert tone="error">
          No se pudo cargar el inventario ({loadError.code} · ref. {loadError.correlationId}).
        </ConfigAlert>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="inventory-search" className="sr-only">
          Buscar producto o variante
        </label>
        <input
          id="inventory-search"
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="Buscar producto o variante…"
          className={`${ADMIN_INPUT_CLASS} max-w-sm`}
          data-testid="admin-inventory-search"
        />
        {query.trim() ? (
          <span className="text-xs text-muted" aria-live="polite">
            Filtrando por “{query.trim()}” en el servidor
          </span>
        ) : null}
      </div>

      <DataTable
        data={rows}
        columns={columns}
        getRowId={(row) => row.variantId}
        status={isPending ? "loading" : "ready"}
        empty={{
          title: query.trim() ? "Sin coincidencias" : "Sin inventario",
          body: query.trim()
            ? "Ninguna variante de stock propio coincide con la búsqueda."
            : "No hay variantes de stock propio para mostrar.",
          ctaLabel: "Importar unidades",
          onCtaClick: () => setImportOpen(true),
        }}
        testId="admin-inventory-table"
      />

      {nextCursor ? (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => loadPage(nextCursor)}
            disabled={isPending}
            className={ADMIN_SECONDARY_CTA_CLASS}
          >
            {isPending ? "Cargando…" : "Cargar más variantes"}
          </button>
        </div>
      ) : null}

      <AdminImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        variants={variantOptions}
        onSubmit={handleImport}
      />

      <AdminStockUnitsModal
        // Remonta por variante: el estado (unidad elegida, motivo) no se filtra
        // de una variante a otra.
        key={unitsFor?.variantId ?? "closed"}
        open={unitsFor !== null}
        variant={unitsFor}
        onClose={() => setUnitsFor(null)}
        onVoided={reload}
      />
    </main>
  );
}
