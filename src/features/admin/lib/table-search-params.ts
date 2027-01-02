export type TableSortDir = "asc" | "desc";

export type TableUrlState = {
  q: string;
  page: number;
  sort: string | null;
  dir: TableSortDir;
  /** Multi-select por columna: columnId → valores seleccionados. */
  facets: Record<string, string[]>;
  /** Columnas visibles; null = default (todas). */
  cols: string[] | null;
};

export const DEFAULT_TABLE_PAGE_SIZE = 10;

const FACET_PREFIX = "f.";

function parsePositiveInt(raw: string | null, fallback: number): number {
  if (raw == null || raw === "") return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return n;
}

/** Clave con prefijo opcional para tablas que comparten página (`rt.page`). */
function prefixedKey(prefix: string, key: string): string {
  return prefix ? `${prefix}.${key}` : key;
}

function facetPrefixOf(prefix: string): string {
  return prefixedKey(prefix, FACET_PREFIX);
}

/**
 * Lee el estado de tabla desde URLSearchParams.
 * Claves: q, page, sort, dir, f.<col>, cols (csv); con prefijo `rt.` si se indica.
 */
export function parseTableSearchParams(
  params: URLSearchParams,
  prefix = "",
): TableUrlState {
  const q = params.get(prefixedKey(prefix, "q")) ?? "";
  const page = parsePositiveInt(params.get(prefixedKey(prefix, "page")), 1);
  const sort = params.get(prefixedKey(prefix, "sort"));
  const dirRaw = params.get(prefixedKey(prefix, "dir"));
  const dir: TableSortDir = dirRaw === "desc" ? "desc" : "asc";

  const facetPrefix = facetPrefixOf(prefix);
  const facets: Record<string, string[]> = {};
  for (const [key, value] of params.entries()) {
    if (!key.startsWith(facetPrefix) || value === "") continue;
    const col = key.slice(facetPrefix.length);
    if (!col) continue;
    const values = value
      .split(",")
      .map((v) => decodeURIComponent(v.trim()))
      .filter(Boolean);
    if (values.length > 0) {
      facets[col] = values;
    }
  }

  const colsRaw = params.get(prefixedKey(prefix, "cols"));
  const cols =
    colsRaw == null || colsRaw === ""
      ? null
      : colsRaw
          .split(",")
          .map((c) => c.trim())
          .filter(Boolean);

  return {
    q,
    page,
    sort: sort && sort.length > 0 ? sort : null,
    dir,
    facets,
    cols,
  };
}

/**
 * Serializa el estado a URLSearchParams (solo claves con valor).
 * No muta params ajenos al prefijo indicado.
 */
export function serializeTableSearchParams(
  state: TableUrlState,
  base?: URLSearchParams,
  prefix = "",
): URLSearchParams {
  const next = new URLSearchParams(base?.toString() ?? "");

  const tableKeys = ["q", "page", "sort", "dir", "cols"];
  for (const key of tableKeys) {
    next.delete(prefixedKey(prefix, key));
  }
  const facetPrefix = facetPrefixOf(prefix);
  for (const key of [...next.keys()]) {
    if (key.startsWith(facetPrefix)) {
      next.delete(key);
    }
  }

  if (state.q.trim()) {
    next.set(prefixedKey(prefix, "q"), state.q.trim());
  }
  if (state.page > 1) {
    next.set(prefixedKey(prefix, "page"), String(state.page));
  }
  if (state.sort) {
    next.set(prefixedKey(prefix, "sort"), state.sort);
    if (state.dir === "desc") {
      next.set(prefixedKey(prefix, "dir"), "desc");
    }
  }
  for (const [col, values] of Object.entries(state.facets)) {
    if (values.length === 0) continue;
    next.set(
      `${facetPrefix}${col}`,
      values.map((v) => encodeURIComponent(v)).join(","),
    );
  }
  if (state.cols != null && state.cols.length > 0) {
    next.set(prefixedKey(prefix, "cols"), state.cols.join(","));
  }

  return next;
}

export function tableSearchParamsEqual(
  a: URLSearchParams,
  b: URLSearchParams,
): boolean {
  const keysA = [...a.keys()].sort();
  const keysB = [...b.keys()].sort();
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i += 1) {
    if (keysA[i] !== keysB[i]) return false;
    const key = keysA[i]!;
    if (a.get(key) !== b.get(key)) return false;
  }
  return true;
}
