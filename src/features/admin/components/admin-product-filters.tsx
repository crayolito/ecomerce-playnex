"use client";

import { useState } from "react";
import type { CategoryOptionDTO } from "../data/catalog-admin-ops";
import { ADMIN_CTA_CLASS, ADMIN_INPUT_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";

export type ProductFilters = { q: string; status: string; category: string };

/**
 * Barra de filtros del listado (AC-PROD-02). El servidor decide: acá solo se
 * arma el input y se delega en la URL; `%`/`_` viajan como texto.
 */
export function AdminProductFilters({
  initial,
  categories,
  onApply,
}: {
  initial: ProductFilters;
  categories: CategoryOptionDTO[];
  onApply: (next: ProductFilters) => void;
}) {
  const [draft, setDraft] = useState<ProductFilters>(initial);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onApply(draft);
      }}
      className="grid gap-3 rounded-xl bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4"
      aria-label="Filtros de productos"
    >
      <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
        Buscar
        <input
          value={draft.q}
          onChange={(event) => setDraft((prev) => ({ ...prev, q: event.target.value }))}
          maxLength={120}
          placeholder="título o slug"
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
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </select>
      </label>
      <div className="flex items-end gap-2">
        <button type="submit" className={ADMIN_CTA_CLASS}>Aplicar</button>
        <button
          type="button"
          onClick={() => {
            const cleared = { q: "", status: "", category: "" };
            setDraft(cleared);
            onApply(cleared);
          }}
          className={ADMIN_SECONDARY_CTA_CLASS}
        >
          Limpiar
        </button>
      </div>
    </form>
  );
}
