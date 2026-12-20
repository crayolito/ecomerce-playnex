"use client";

import { useId, useMemo, useState, type KeyboardEvent } from "react";
import { filterCategoryOptions } from "../lib/category-combobox";
import { ADMIN_INPUT_CLASS } from "../lib/admin-ui";

const OPTION_CLASS =
  "flex min-h-10 cursor-pointer items-center rounded-md px-2 text-sm text-text hover:bg-bg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action";

export type CategoryComboboxOption = { id: string; name: string };

/**
 * Combobox buscable de categorías (rol combobox/listbox/option, teclado y click).
 * La lista muestra ~4 filas visibles con scroll propio (`max-h-40`).
 * `allowNone` agrega la opción «Sin categoría» (selector único legacy/multicategoría).
 */
export function AdminCategoryCombobox({
  id,
  options,
  value,
  onChange,
  disabled = false,
  allowNone = true,
  ariaLabel = "Categoría",
  placeholder = "Buscar categoría…",
}: {
  id?: string;
  options: readonly CategoryComboboxOption[];
  value: string;
  onChange: (categoryId: string) => void;
  disabled?: boolean;
  allowNone?: boolean;
  ariaLabel?: string;
  placeholder?: string;
}) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const listboxId = `${inputId}-listbox`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);

  const selected = options.find((option) => option.id === value);
  const filtered = useMemo(() => filterCategoryOptions(options, query), [options, query]);
  const items = useMemo(
    () => (allowNone ? [{ id: "", name: "Sin categoría" }, ...filtered] : filtered),
    [filtered, allowNone],
  );

  const choose = (categoryId: string) => {
    onChange(categoryId);
    setQuery("");
    setOpen(false);
    setActiveIndex(-1);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => Math.min(index + 1, items.length - 1));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => Math.max(index - 1, 0));
      return;
    }
    if (event.key === "Enter") {
      if (open && activeIndex >= 0 && items[activeIndex]) {
        event.preventDefault();
        choose(items[activeIndex]!.id);
      }
      return;
    }
    if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        setOpen(false);
        setQuery("");
        setActiveIndex(-1);
      }
    }
  };

  const activeId =
    open && activeIndex >= 0 && items[activeIndex]
      ? `${listboxId}-opt-${activeIndex}`
      : undefined;

  return (
    <div
      className="relative"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setOpen(false);
          setQuery("");
          setActiveIndex(-1);
        }
      }}
    >
      <input
        id={inputId}
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listboxId}
        aria-autocomplete="list"
        aria-activedescendant={activeId}
        autoComplete="off"
        disabled={disabled}
        className={ADMIN_INPUT_CLASS}
        value={open ? query : (selected?.name ?? "")}
        placeholder={selected?.name ?? placeholder}
        onFocus={() => {
          setOpen(true);
          setQuery("");
          setActiveIndex(-1);
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          setActiveIndex(-1);
        }}
        onKeyDown={onKeyDown}
      />
      <ul
        id={listboxId}
        role="listbox"
        aria-label="Categorías"
        hidden={!open}
        className="absolute z-30 mt-1 max-h-40 w-full overflow-y-auto rounded-lg border border-surface bg-surface p-1 shadow-elevate-lg"
      >
        {items.map((item, index) => {
          const isSelected = value === item.id;
          const isActive = activeIndex === index;
          return (
            <li
              key={item.id === "" ? "__none__" : item.id}
              id={`${listboxId}-opt-${index}`}
              role="option"
              aria-selected={isSelected}
              className={`${OPTION_CLASS} ${isActive ? "bg-bg" : ""} ${isSelected ? "font-semibold text-action-text" : ""}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(item.id)}
            >
              {item.name}
            </li>
          );
        })}
        {filtered.length === 0 ? (
          <li role="presentation" className="px-2 py-1.5 text-xs text-muted">
            Sin resultados
          </li>
        ) : null}
      </ul>
    </div>
  );
}
