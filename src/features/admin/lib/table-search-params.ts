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

/**
 * Lee el estado de tabla desde URLSearchParams.
 * Claves: q, page, sort, dir, f.<col>, cols (csv).
 */
export function parseTableSearchParams(
  params: URLSearchParams,
): TableUrlState {
  const q = params.get("q") ?? "";
  const page = parsePositiveInt(params.get("page"), 1);
  const sort = params.get("sort");
  const dirRaw = params.get("dir");
  const dir: TableSortDir = dirRaw === "desc" ? "desc" : "asc";

  const facets: Record<string, string[]> = {};
  for (const [key, value] of params.entries()) {
    if (!key.startsWith(FACET_PREFIX) || value === "") continue;
    const col = key.slice(FACET_PREFIX.length);
    if (!col) continue;
    const values = value
      .split(",")
      .map((v) => decodeURIComponent(v.trim()))
      .filter(Boolean);
    if (values.length > 0) {
      facets[col] = values;
    }
  }

  const colsRaw = params.get("cols");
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
 * No muta params ajenos que no sean de tabla.
 */
export function serializeTableSearchParams(
  state: TableUrlState,
  base?: URLSearchParams,
): URLSearchParams {
  const next = new URLSearchParams(base?.toString() ?? "");

  const tableKeys = ["q", "page", "sort", "dir", "cols"];
  for (const key of tableKeys) {
    next.delete(key);
  }
  for (const key of [...next.keys()]) {
    if (key.startsWith(FACET_PREFIX)) {
      next.delete(key);
    }
  }

  if (state.q.trim()) {
    next.set("q", state.q.trim());
  }
  if (state.page > 1) {
    next.set("page", String(state.page));
  }
  if (state.sort) {
    next.set("sort", state.sort);
    if (state.dir === "desc") {
      next.set("dir", "desc");
    }
  }
  for (const [col, values] of Object.entries(state.facets)) {
    if (values.length === 0) continue;
    next.set(
      `${FACET_PREFIX}${col}`,
      values.map((v) => encodeURIComponent(v)).join(","),
    );
  }
  if (state.cols != null && state.cols.length > 0) {
    next.set("cols", state.cols.join(","));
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
