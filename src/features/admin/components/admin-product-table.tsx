"use client";

import Link from "next/link";
import type { ProductRowDTO } from "../data/catalog-admin-ops";
import { productStockLabel } from "../lib/admin-product-draft";
import { ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";

function StatusPill({
  status,
  onClick,
  pending,
}: {
  status: "active" | "hidden";
  onClick: () => void;
  pending: boolean;
}) {
  const label = status === "active" ? "Activo" : "Oculto";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={pending}
      aria-pressed={status === "active"}
      aria-label={`${label}: clic para ${status === "active" ? "ocultar" : "mostrar"}`}
      title={status === "active" ? "Clic para ocultar" : "Clic para mostrar"}
      className={`inline-flex cursor-pointer items-center rounded-full px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-wait disabled:opacity-60 ${
        status === "active" ? "border border-action bg-bg text-action-text" : "bg-bg text-muted"
      }`}
    >
      {label}
    </button>
  );
}

function categoryNames(row: ProductRowDTO): string {
  if (row.categories.length > 0) return row.categories.map((category) => category.name).join(", ");
  return row.categoryName ?? "Sin categoría";
}

/**
 * Tabla de productos del listado real: título+slug, categorías y proveedor,
 * variantes, stock, estado clickeable, oferta del home Sí/No y acciones.
 */
export function AdminProductsTable({
  items,
  editHref,
  homeFeaturedIds,
  onToggleHomeOffer,
  onToggleStatus,
  pending = false,
}: {
  items: ProductRowDTO[];
  editHref: (row: ProductRowDTO) => string;
  homeFeaturedIds: readonly string[];
  onToggleHomeOffer: (row: ProductRowDTO) => void;
  onToggleStatus: (row: ProductRowDTO) => void;
  pending?: boolean;
}) {
  const featured = new Set(homeFeaturedIds);
  return (
    <div className="overflow-x-auto rounded-xl bg-surface shadow-elevate-sm">
      <table className="w-full min-w-[760px] text-left text-sm">
        <caption className="sr-only">Productos con los filtros aplicados</caption>
        <thead className="border-b border-surface bg-bg/40 text-xs uppercase tracking-wide text-muted">
          <tr>
            <th scope="col" className="px-3 py-3 font-medium">Producto</th>
            <th scope="col" className="px-3 py-3 font-medium">Categoría y proveedor</th>
            <th scope="col" className="px-3 py-3 font-medium">Variantes</th>
            <th scope="col" className="px-3 py-3 font-medium">Stock</th>
            <th scope="col" className="px-3 py-3 font-medium">Estado</th>
            <th scope="col" className="px-3 py-3 font-medium">Oferta</th>
            <th scope="col" className="px-3 py-3 font-medium">Acciones</th>
          </tr>
        </thead>
        <tbody>
          {items.map((row) => {
            const onHome = featured.has(row.id);
            return (
              <tr key={row.id} className="border-b border-surface/80 last:border-0 align-middle">
                <td className="px-3 py-3">
                  <span className="block font-medium text-text">{row.title}</span>
                  <span className="block text-xs text-muted">{row.slug}</span>
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex min-w-[12rem] flex-col gap-1">
                    <span className="text-text">{categoryNames(row)}</span>
                    <span className="text-xs text-muted">{row.provider ?? "Admin"}</span>
                  </div>
                </td>
                <td className="px-3 py-2.5 tabular-nums text-text">{row.variantCount}</td>
                <td className="px-3 py-2.5 tabular-nums text-text">
                  {productStockLabel(row.stockAvailable, row)}
                </td>
                <td className="px-3 py-3">
                  <StatusPill status={row.status} onClick={() => onToggleStatus(row)} pending={pending} />
                </td>
                <td className="px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => onToggleHomeOffer(row)}
                    disabled={pending}
                    aria-pressed={onHome}
                    aria-label={`Oferta del home: ${onHome ? "Sí" : "No"}`}
                    className={`inline-flex min-h-7 min-w-10 cursor-pointer items-center justify-center rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-wait disabled:opacity-60 ${
                      onHome
                        ? "border-action bg-bg text-action-text"
                        : "border-surface bg-bg text-muted"
                    }`}
                  >
                    {onHome ? "Sí" : "No"}
                  </button>
                </td>
                <td className="px-3 py-3">
                  <Link href={editHref(row)} className={ADMIN_SECONDARY_CTA_CLASS}>
                    Editar
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
