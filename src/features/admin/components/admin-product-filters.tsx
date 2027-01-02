"use client";

import { useState } from "react";
import type { CategoryOptionDTO } from "../data/catalog-admin-ops";
import { ADMIN_CTA_CLASS, ADMIN_INPUT_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";

export type ProductFilters = {
  q: string;
  status: string;
  category: string;
  provider: string;
  stock: string;
  variants: string;
};

const EMPTY_FILTERS: ProductFilters = {
  q: "",
  status: "",
  category: "",
  provider: "",
  stock: "",
  variants: "",
};

/**
 * Barra de filtros del listado (AC-PROD-02). El servidor decide: acá solo se
 * arma el input y se delega en la URL; `%`/`_` viajan como texto.
 */
export function AdminProductFilters({
  initial,
  categories,
  providers,
  onApply,
}: {
  initial: ProductFilters;
  categories: CategoryOptionDTO[];
  providers: string[];
  onApply: (next: ProductFilters) => void;
}) {
  const [draft, setDraft] = useState<ProductFilters>(initial);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onApply(draft);
      }}
      className="grid gap-3 rounded-xl bg-surface p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
      aria-label="Filtros de productos"
    >
      <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
        Buscar
        <input
          value={draft.q}
          onChange={(event) => setDraft((prev) => ({ ...prev, q: event.target.value }))}
          maxLength={120}
          placeholder="título, slug o variante"
          className={ADMIN_INPUT_CLASS}
        />
      </label>
      <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
        Estado
        <select
          value={draft.status}
          onChange={(event) => setDraft((prev) => ({ ...prev, status: event.target.value }))}
          className={ADMIN_INPUT_CLASS}
        >
          <option value="">Todos</option>
          <option value="active">Activo</option>
          <option value="hidden">Oculto</option>
        </select>
      </label>
      <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
        Categoría
        <select
          value={draft.category}
          onChange={(event) => setDraft((prev) => ({ ...prev, category: event.target.value }))}
          className={ADMIN_INPUT_CLASS}
        >
          <option value="">Todas</option>
          <option value="none">Sin categoría</option>
          {categories
            .filter((category) => category.status === "active")
            .map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
        </select>
      </label>
      <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
        Proveedor
        <select
          value={draft.provider}
          onChange={(event) => setDraft((prev) => ({ ...prev, provider: event.target.value }))}
          className={ADMIN_INPUT_CLASS}
        >
          <option value="">Todos</option>
          <option value="admin">Admin</option>
          {providers.map((provider) => (
            <option key={provider} value={provider}>
              {provider}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
        Stock
        <select
          value={draft.stock}
          onChange={(event) => setDraft((prev) => ({ ...prev, stock: event.target.value }))}
          className={ADMIN_INPUT_CLASS}
        >
          <option value="">Todos</option>
          <option value="in">Con stock</option>
          <option value="out">Sin stock</option>
        </select>
      </label>
      <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
        Variantes
        <select
          value={draft.variants}
          onChange={(event) => setDraft((prev) => ({ ...prev, variants: event.target.value }))}
          className={ADMIN_INPUT_CLASS}
        >
          <option value="">Todas</option>
          <option value="0">0</option>
          <option value="1">1</option>
          <option value="2">2</option>
          <option value="3plus">3 o más</option>
        </select>
      </label>
      <div className="flex items-end gap-2">
        <button type="submit" className={ADMIN_CTA_CLASS}>Aplicar</button>
        <button
          type="button"
          onClick={() => {
            setDraft(EMPTY_FILTERS);
            onApply(EMPTY_FILTERS);
          }}
          className={ADMIN_SECONDARY_CTA_CLASS}
        >
          Limpiar
        </button>
      </div>
    </form>
  );
}
