/**
 * Filtro local del combobox de categorías del drawer de producto.
 * Normaliza diacríticos y mayúsculas para buscar por nombre sin depender del backend.
 */
export function normalizeCategorySearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("es")
    .trim();
}

export function filterCategoryOptions<T extends { name: string }>(
  options: readonly T[],
  query: string,
): T[] {
  const normalizedQuery = normalizeCategorySearch(query);
  if (normalizedQuery === "") return [...options];
  return options.filter((option) => normalizeCategorySearch(option.name).includes(normalizedQuery));
}
