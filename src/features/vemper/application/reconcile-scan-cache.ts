import type { ZonaMovieClient } from "../ports/zonamovie-client";
import {
  findLineByNotes,
  normalizeLinesPage,
  type NormalizedLinesPage,
} from "../domain/zonamovie-shape";
import { RECONCILE_MAX_PAGES, shouldKeepScanning } from "../domain/reconcile-window";
import { RECONCILE_PER_PAGE, type ReconcileScan } from "./reconcile-line";

/**
 * Snapshot paginado de `GET /lines` compartido por un lote de reconciliación
 * (S6, bloqueante de go-live): las páginas se piden a demanda UNA vez dentro
 * del TTL y el estado vive en esta instancia, nunca en un módulo global.
 */
export const RECONCILE_SNAPSHOT_TTL_MS = 120_000;

export type ReconcileScanner = {
  scan(externalRef: string): Promise<ReconcileScan>;
};

export type ReconcileScannerOptions = {
  /** Reloj inyectable (`ms`); por defecto el reloj real. */
  now?: () => number;
  /** TTL del snapshot (`ms`); por defecto `RECONCILE_SNAPSHOT_TTL_MS`. */
  ttlMs?: number;
};

type PageFetchOutcome =
  | { ok: true; parsed: NormalizedLinesPage }
  | { ok: false; reason: string };

type Snapshot = {
  createdAt: number;
  /** Promesa memoizada por página: un error/truncado no se vuelve a pedir. */
  pages: Map<number, Promise<PageFetchOutcome>>;
};

export function createReconcileScanner(
  client: Pick<ZonaMovieClient, "lines">,
  options: ReconcileScannerOptions = {},
): ReconcileScanner {
  const now = options.now ?? Date.now;
  const requestedTtl = options.ttlMs ?? RECONCILE_SNAPSHOT_TTL_MS;
  const ttlMs = Number.isFinite(requestedTtl) ? Math.max(0, requestedTtl) : RECONCILE_SNAPSHOT_TTL_MS;
  let snapshot: Snapshot | null = null;

  function currentSnapshot(nowMs: number): Snapshot {
    if (!snapshot || nowMs - snapshot.createdAt >= ttlMs) {
      snapshot = { createdAt: nowMs, pages: new Map() };
    }
    return snapshot;
  }

  function pageFor(target: Snapshot, page: number): Promise<PageFetchOutcome> {
    const cached = target.pages.get(page);
    if (cached) return cached;
    const fetchPage = (async (): Promise<PageFetchOutcome> => {
      const call = await client.lines({ page, perPage: RECONCILE_PER_PAGE });
      if (!call.ok) {
        return { ok: false, reason: `GET /lines ${call.kind}` };
      }
      return { ok: true, parsed: normalizeLinesPage(call.body) };
    })();
    target.pages.set(page, fetchPage);
    return fetchPage;
  }

  return {
    async scan(externalRef: string): Promise<ReconcileScan> {
      const target = currentSnapshot(now());
      for (let pageNo = 1; pageNo <= RECONCILE_MAX_PAGES; pageNo++) {
        const outcome = await pageFor(target, pageNo);
        if (!outcome.ok) return { kind: "inconclusive", reason: outcome.reason };

        const parsed = outcome.parsed;
        const found = findLineByNotes(parsed.items, externalRef);
        if (found) return { kind: "found", line: found };

        const reachedEnd =
          parsed.items.length < RECONCILE_PER_PAGE ||
          (parsed.total !== null && pageNo * RECONCILE_PER_PAGE >= parsed.total);
        if (reachedEnd) return { kind: "absent" };

        const keep = shouldKeepScanning({
          page: pageNo,
          itemCount: parsed.items.length,
          perPage: RECONCILE_PER_PAGE,
          total: parsed.total,
        });
        if (!keep) return { kind: "inconclusive", reason: "scan truncado por tope de páginas" };
      }
      return { kind: "inconclusive", reason: "scan truncado por tope de páginas" };
    },
  };
}
