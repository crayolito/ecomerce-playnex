/**
 * Nombres visibles de categorías: corrige faltantes de tilde/typo conocidos
 * de taxonomías importadas (`Gif Card` → `Gift Cards`) sin tocar los slugs
 * ni los datos de origen. Un nombre no listado se muestra tal como viene.
 */
const CATEGORY_LABEL_OVERRIDES: Readonly<Record<string, string>> = {
  "gif card": "Gift Cards",
  "gift card": "Gift Cards",
  "gift cards": "Gift Cards",
  "direct top up": "Recargas directas",
  "software & apps": "Software y apps",
  "software and apps": "Software y apps",
};

export function categoryDisplayName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) return trimmed;
  return CATEGORY_LABEL_OVERRIDES[trimmed.toLowerCase()] ?? trimmed;
}
