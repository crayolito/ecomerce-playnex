"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { CategoryOptionDTO, ProductRowDTO } from "../data/catalog-admin-ops";
import { productStockLabel } from "../lib/admin-product-draft";
import { ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";

function StatusPill({ status }: { status: "active" | "hidden" }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${
        status === "active" ? "border border-action bg-bg text-action-text" : "bg-bg text-muted"
      }`}
    >
      {status === "active" ? "Activo" : "Oculto"}
    </span>
  );
}

function categoryNames(row: ProductRowDTO): string {
  if (row.categories.length > 0) return row.categories.map((category) => category.name).join(", ");
  return row.categoryName ?? "Sin categoría";
}

function ProductCategoryCell({
  row,
  categories,
  onSaveCategories,
  pending,
}: {
  row: ProductRowDTO;
  categories: readonly CategoryOptionDTO[];
  onSaveCategories: (row: ProductRowDTO, categoryIds: string[]) => void;
  pending: boolean;
}) {
  const [selected, setSelected] = useState<string[]>(row.categoryIds);
  const sorted = useMemo(() => {
    return [...categories].sort((a, b) => {
      if (a.status !== b.status) return a.status === "active" ? -1 : 1;
      return a.name.localeCompare(b.name, "es");
    });
  }, [categories]);

  const toggle = (categoryId: string) => {
    setSelected((prev) =>
      prev.includes(categoryId) ? prev.filter((id) => id !== categoryId) : [...prev, categoryId],
    );
  };

  return (
    <div className="flex min-w-[12rem] flex-col gap-1.5">
      <span className="text-text">{categoryNames(row)}</span>
      <span className="text-xs text-muted">{row.provider ?? "Admin"}</span>
      <details className="text-xs">
        <summary className="cursor-pointer text-action-text">Asignar categorías</summary>
        <fieldset className="mt-2 flex max-h-40 flex-col gap-1 overflow-y-auto">
          <legend className="sr-only">Categorías de {row.title}</legend>
          {sorted.map((category) => (
            <label key={category.id} className="flex min-h-8 items-center gap-2 text-text">
              <input
                type="checkbox"
                checked={selected.includes(category.id)}
                disabled={pending}
                onChange={() => toggle(category.id)}
              />
              <span>
                {category.name}
                {category.status === "active" ? "" : " (oculta)"}
              </span>
            </label>
          ))}
        </fieldset>
        <button
          type="button"
          className={`${ADMIN_SECONDARY_CTA_CLASS} mt-2`}
          disabled={pending}
          onClick={() => onSaveCategories(row, selected)}
        >
          Guardar categorías
        </button>
      </details>
    </div>
  );
}

/**
 * Tabla de productos del listado real: título+slug, categorías, origen,
 * variantes, stock, estado, oferta del home y acciones.
 */
export function AdminProductsTable({
  items,
  categories,
  editHref,
  onArchive,
  homeFeaturedIds,
  onToggleHomeOffer,
  onSaveCategories,
  pending = false,
}: {
  items: ProductRowDTO[];
  categories: readonly CategoryOptionDTO[];
  editHref: (row: ProductRowDTO) => string;
  onArchive: (row: ProductRowDTO) => void;
  homeFeaturedIds: readonly string[];
  onToggleHomeOffer: (row: ProductRowDTO) => void;
  onSaveCategories: (row: ProductRowDTO, categoryIds: string[]) => void;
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
            <th scope="col" className="px-3 py-3 font-medium">Categorías</th>
            <th scope="col" className="px-3 py-3 font-medium">Variantes</th>
            <th scope="col" className="px-3 py-3 font-medium">Stock</th>
            <th scope="col" className="px-3 py-3 font-medium">Estado</th>
            <th scope="col" className="px-3 py-3 font-medium">Destacado</th>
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
                <td className="px-3 py-2.5 text-text">
                  <ProductCategoryCell
                    key={`${row.id}:${row.categoryIds.join(",")}`}
                    row={row}
                    categories={categories}
                    onSaveCategories={onSaveCategories}
                    pending={pending}
                  />
                </td>
                <td className="px-3 py-2.5 tabular-nums text-text">{row.variantCount}</td>
                <td className="px-3 py-2.5 tabular-nums text-text">
                  {productStockLabel(row.stockAvailable, row)}
                </td>
                <td className="px-3 py-3"><StatusPill status={row.status} /></td>
                <td className="px-3 py-2.5 text-text">{row.isFeatured ? "Sí" : "—"}</td>
                <td className="px-3 py-3">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onToggleHomeOffer(row)}
                      disabled={pending}
                      className={ADMIN_SECONDARY_CTA_CLASS}
                    >
                      {onHome ? "Quitar oferta" : "Agregar a ofertas"}
                    </button>
                    <Link href={editHref(row)} className={ADMIN_SECONDARY_CTA_CLASS}>
                      Editar
                    </Link>
                    <button type="button" onClick={() => onArchive(row)} className={ADMIN_SECONDARY_CTA_CLASS}>
                      Archivar
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
