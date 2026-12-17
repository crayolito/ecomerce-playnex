/**
 * Lógica pura de la búsqueda rápida del header (S9): debounce, mínimo de
 * caracteres, parseo de la respuesta y URLs de destino. Sin React ni fetch,
 * para poder testear sin DOM.
 */

export const HEADER_SEARCH_MIN_CHARS = 2;
export const HEADER_SEARCH_DEBOUNCE_MS = 220;
export const HEADER_SEARCH_SUGGESTION_LIMIT = 5;

export type HeaderSearchSuggestion = {
  id: string;
  slug: string;
  name: string;
  categoryName: string | null;
  imageSrc: string;
  imageAlt: string;
  isAvailable: boolean;
};

/** URL del catálogo completo con el término como `?q=`. */
export function catalogSearchHref(term: string): string {
  const normalized = term.trim();
  if (!normalized) return "/catalogo";
  return `/catalogo?q=${encodeURIComponent(normalized)}`;
}

/** URL del detalle del producto sugerido. */
export function productDetailHref(slug: string): string {
  return `/productos/${encodeURIComponent(slug)}`;
}

/** Término listo para consultar (o `null` si aún no amerita buscar). */
export function normalizeHeaderSearchTerm(raw: string): string | null {
  const normalized = raw.replace(/\s+/g, " ").trim();
  if (normalized.length < HEADER_SEARCH_MIN_CHARS) return null;
  return normalized.slice(0, 80);
}

type SearchPayload = {
  items?: unknown;
};

function isSuggestion(value: unknown): value is HeaderSearchSuggestion {
  if (value === null || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.slug === "string" &&
    typeof record.name === "string" &&
    typeof record.imageSrc === "string" &&
    typeof record.imageAlt === "string" &&
    typeof record.isAvailable === "boolean" &&
    (record.categoryName === null || typeof record.categoryName === "string")
  );
}

/** Defensa de borde: solo se confían sugerencias con la forma esperada y se acotan a 5. */
export function parseSearchSuggestions(payload: unknown): HeaderSearchSuggestion[] {
  const data = (payload as { data?: SearchPayload } | null)?.data;
  const items = data?.items;
  if (!Array.isArray(items)) return [];
  return items
    .filter(isSuggestion)
    .slice(0, HEADER_SEARCH_SUGGESTION_LIMIT);
}
