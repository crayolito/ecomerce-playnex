"use client";

import { useId, useMemo, useState } from "react";
import { CATEGORY_ICON_IDS } from "../../../../data/home-editable";
import type { CategoryIconId } from "../../../../data/home-editable.types";
import { CategoryIcon } from "../../shop-home/components/category-icon";
import { ADMIN_INPUT_CLASS } from "../lib/admin-ui";
import { CATEGORY_ICON_LABELS } from "./admin-home-labels";

type AdminCategoryIconPickerProps = {
  id: string;
  value: CategoryIconId | "";
  onChange: (next: CategoryIconId) => void;
  error?: string;
  disabled?: boolean;
};

/** Selector de ícono SVG de categoría (S7): visible, buscable y obligatorio al crear. */
export function AdminCategoryIconPicker({
  id,
  value,
  onChange,
  error,
  disabled = false,
}: AdminCategoryIconPickerProps) {
  const [query, setQuery] = useState("");
  const searchId = useId();
  const errorId = `${id}-error`;
  const options = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return CATEGORY_ICON_IDS;
    return CATEGORY_ICON_IDS.filter((icon) => {
      const label = CATEGORY_ICON_LABELS[icon].toLowerCase();
      return icon.includes(term) || label.includes(term);
    });
  }, [query]);

  return (
    <fieldset className="space-y-3 rounded-lg border border-surface p-3">
      <legend className="px-1 text-xs font-medium uppercase tracking-wide text-muted">
        Ícono de categoría <span className="text-danger">*</span>
      </legend>
      <label
        htmlFor={searchId}
        className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted"
      >
        Buscar ícono
        <input
          id={searchId}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Ej. regalo, streaming, música…"
          className={ADMIN_INPUT_CLASS}
          disabled={disabled}
        />
      </label>
      <div
        id={id}
        role="radiogroup"
        aria-label="Ícono de categoría"
        aria-required="true"
        aria-invalid={error ? "true" : undefined}
        aria-describedby={error ? errorId : undefined}
        className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3"
      >
        {options.map((icon) => {
          const selected = value === icon;
          const label = CATEGORY_ICON_LABELS[icon];
          return (
            <button
              key={icon}
              type="button"
              role="radio"
              aria-checked={selected}
              data-testid={`category-icon-option-${icon}`}
              onClick={() => onChange(icon)}
              disabled={disabled}
              className={`flex min-h-11 items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action ${
                selected
                  ? "border-action bg-action/10 text-text"
                  : "border-surface bg-bg text-muted hover:border-action/50 hover:text-text"
              }`}
            >
              <CategoryIcon id={icon} className="h-5 w-5 shrink-0" />
              <span className="min-w-0 truncate">{label}</span>
            </button>
          );
        })}
      </div>
      {options.length === 0 ? (
        <p className="text-xs text-muted">No hay íconos que coincidan con la búsqueda.</p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
