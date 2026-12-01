import type { FilterFn } from "@tanstack/react-table";

/** Filtro multi-select: la celda debe estar en el array de valores. */
export function arrIncludesSome<TData>(
  row: Parameters<FilterFn<TData>>[0],
  columnId: string,
  filterValue: unknown,
): boolean {
  if (!Array.isArray(filterValue) || filterValue.length === 0) return true;
  const value = String(row.getValue(columnId) ?? "");
  return filterValue.includes(value);
}
